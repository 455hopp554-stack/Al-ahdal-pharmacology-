import React, { Suspense, lazy, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Baby,
  BadgeCheck,
  BarChart3,
  Barcode,
  BookOpen,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  CloudOff,
  CloudUpload,
  DatabaseBackup,
  Download,
  FileText,
  FlaskConical,
  FolderTree,
  GitCompareArrows,
  GraduationCap,
  Heart,
  HeartHandshake,
  History,
  Home,
  Languages,
  Library,
  Menu,
  Moon,
  NotebookPen,
  Pill,
  Plus,
  Redo2,
  RefreshCw,
  Repeat,
  Search,
  Settings,
  ShieldAlert,
  ShieldPlus,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Undo2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AppView,
  Category,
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
  getAntidotesCount,
  reconcileAndPersistPendingAntidotes,
  subscribeAntidotesChange,
} from './db/antidotesDb';
import {
  getMedicalAbbreviationsCount,
  subscribeMedicalAbbreviationsChange,
} from './db/medicalAbbreviationsDb';
import { unlockScannerAudio } from './utils/barcodeAudio';
import {
  formatLocalDeviceTimestamps,
  generateId,
  getDB,
  getSyncMeta,
  loadCoreSnapshot,
  loadDeferredSnapshotDetails,
  loadSingleDrugById,
  normalizeText,
  recordDrugView,
  reorderCategorySibling,
  saveSyncedSettings,
  seedInitialGeneralPharmacologyIfNeeded,
  setDrugsMarketAvailabilityBulk,
  toggleDrugMarketAvailability,
  toggleFavorite,
  updateDrugPriceOnly,
  type SnapshotData,
} from './db/database';
import {
  evaluateSafePriceApplication,
  getDrugSfdaMeta,
  lookupSfdaPriceByBarcodeOrDrug,
  saveDrugSfdaMeta,
  sfdaResultToMeta,
} from './utils/sfdaPriceTracker';
import {
  getActiveCountryMarketSettings,
  hydrateCountryMarketSettings,
  isScheduledPriceUpdateDue,
  saveCountryMarketSettings,
  setCountryMarketUserScope,
  subscribeCountryMarketSettings,
} from './utils/countryMarketSettings';
import type { OpenFdaLabelSnippet } from './utils/openFdaLookup';
import { getCategoryPath } from './utils/categoriesTree';
import { countUniqueManufacturerCompanies } from './utils/companiesEngine';
import {
  COMPANY_DECISIONS_CHANGED_EVENT,
  loadCompanyDecisions,
} from './utils/companyDecisionsStorage';
import {
  matchesPreparedBilingualQuery,
  prepareBilingualQuery,
  prepareBilingualSearchEntry,
} from './utils/bilingualSearch';
import { sortDrugsMarketAvailableFirst } from './utils/drugSorting';
import { stripRichTextFormatting } from './utils/richText';
import { clearUnusedBlobObjectUrls } from './utils/blobUrlCache';
import { runEnglishAutoCapMigrationIfNeeded } from './utils/englishMigration';
import {
  inspectLegacyDatabase,
  type LegacyInspectionResult,
} from './utils/legacyMigration';
import { LegacyMigrationBanner } from './components/LegacyMigrationBanner';
import {
  SIDEBAR_HOME_ID,
  createInitialSidebarExpandedState,
  resolveSidebarGroupItemIds,
  toggleSidebarGroup,
  type SidebarExpandedState,
  type SidebarGroupId,
} from './utils/sidebarGroups';
import { buildTherapeuticPopulationIndex } from './utils/therapeuticEngine';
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
import type { CategoryLevelMode, CategoryModalState } from './components/CategoryModal';
import type { SmartEntryApplyPayload } from './components/SmartDrugEntryModal';
import type { SmartMoveMode } from './utils/smartMove';
import { VoiceSearchButton } from './components/VoiceSearchButton';
import { HomeView } from './views/HomeView';
import { CategoriesView } from './views/CategoriesView';
import { DrugsSearchView } from './views/DrugsSearchView';
import { ImageLightboxModal } from './components/ImageLightboxModal';
import { ViewportScrollbar } from './components/ViewportScrollbar';
import {
  subscribeDrugImageLightbox,
  type DrugLightboxRequest,
} from './utils/drugLightboxBridge';

function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    if (
      import.meta.env.DEV &&
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      navigator.onLine !== false
    ) {
      const win = window as Window & {
        __PHARMA_VITE_REACT_HASH?: string;
        __pharmaForceRefresh?: () => void;
      };
      const bootHash = win.__PHARMA_VITE_REACT_HASH;
      if (bootHash) {
        try {
          const res = await fetch('/__pharma_vite_hash', {
            cache: 'no-store',
            signal: AbortSignal.timeout(1500),
          });
          if (res.ok) {
            const data = (await res.json()) as { browserHash?: string };
            if (data?.browserHash && data.browserHash !== bootHash) {
              const key = 'pharma_vite_hash_reload_at';
              const prev = Number(sessionStorage.getItem(key) || '0');
              if (!prev || Date.now() - prev > 15000) {
                sessionStorage.setItem(key, String(Date.now()));
                if (typeof win.__pharmaForceRefresh === 'function') {
                  win.__pharmaForceRefresh();
                } else {
                  window.location.reload();
                }
                return await new Promise<never>(() => {});
              }
            }
          }
        } catch {
          // Non-fatal; proceed to loader()
        }
      }
    }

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
const CopyCategoryModal = lazyWithRetry(() =>
  import('./components/CopyCategoryModal').then((m) => ({ default: m.CopyCategoryModal }))
);
const SmartMoveModal = lazyWithRetry(() =>
  import('./components/SmartMoveModal').then((m) => ({ default: m.SmartMoveModal }))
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
const CompaniesView = lazyWithRetry(() =>
  import('./views/CompaniesView').then((m) => ({ default: m.CompaniesView }))
);
const TherapeuticEncyclopediaView = lazyWithRetry(() =>
  import('./views/TherapeuticEncyclopediaView').then((m) => ({
    default: m.TherapeuticEncyclopediaView,
  }))
);
const AntidotesView = lazyWithRetry(() =>
  import('./views/AntidotesView').then((m) => ({
    default: m.AntidotesView,
  }))
);
const MedicalAbbreviationsView = lazyWithRetry(() =>
  import('./views/MedicalAbbreviationsView').then((m) => ({
    default: m.MedicalAbbreviationsView,
  }))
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
const SettingsView = lazyWithRetry(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const BatchSfdaPriceModal = lazyWithRetry(() =>
  import('./components/BatchSfdaPriceModal').then((m) => ({
    default: m.BatchSfdaPriceModal,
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
  const [selectedCompanyKey, setSelectedCompanyKey] = useState<string | null>(null);
  const [drugDetailReturnView, setDrugDetailReturnView] = useState<
    'drugs' | 'categories' | 'companies' | 'pregnancy-drugs' | 'pediatric-drugs' | 'antidotes'
  >('drugs');
  const [drugDetailCategoryId, setDrugDetailCategoryId] = useState<string | null>(null);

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
  const [copyCategoryTarget, setCopyCategoryTarget] = useState<Category | null>(null);
  const [smartMoveTarget, setSmartMoveTarget] = useState<{
    category: Category;
    initialMode?: SmartMoveMode;
    preselectedDrugIds?: string[];
    includeSubcategories?: boolean;
  } | null>(null);
  const [moveSelectionResetToken, setMoveSelectionResetToken] = useState(0);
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
  // Manual accordion state: all four sidebar groups always start closed on a new session
  const [expandedSidebarGroups, setExpandedSidebarGroups] = useState<SidebarExpandedState>(() =>
    createInitialSidebarExpandedState()
  );
  const handleToggleSidebarGroup = useCallback((groupId: SidebarGroupId) => {
    setExpandedSidebarGroups((prev) => toggleSidebarGroup(prev, groupId));
  }, []);

  // Global Search Suggestions (debounced for fluid typing)
  const [globalQuery, setGlobalQuery] = useState(() => initialNav?.globalQuery ?? '');
  const [debouncedGlobalQuery, setDebouncedGlobalQuery] = useState(() => initialNav?.globalQuery ?? '');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!globalQuery.trim()) {
      setDebouncedGlobalQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedGlobalQuery(globalQuery);
    }, 140);
    return () => window.clearTimeout(timer);
  }, [globalQuery]);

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
  const [legacyInspection, setLegacyInspection] = useState<LegacyInspectionResult | null>(null);
  const [legacyBannerDismissedUid, setLegacyBannerDismissedUid] = useState<string | null>(null);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [settingsBatchModal, setSettingsBatchModal] = useState<{
    open: boolean;
    initialScope: 'all' | 'missing_only';
  }>({ open: false, initialScope: 'missing_only' });
  const [, setCountrySettingsTick] = useState(0);
  const [undoUi, setUndoUi] = useState<UndoUiState>(() => getUndoUiState());
  const [undoToast, setUndoToast] = useState<string | null>(null);

  useEffect(() => subscribePwaUpdateState(setPwaUpdate), []);
  useEffect(() => subscribeUndoState(() => setUndoUi(getUndoUiState())), []);
  useEffect(() => subscribeCountryMarketSettings(() => setCountrySettingsTick((v) => v + 1)), []);
  useEffect(() => {
    const scope = syncStats.userUid || 'local_device';
    setCountryMarketUserScope(scope);
    void hydrateCountryMarketSettings(scope);
    if (syncStats.userUid) {
      let cancelled = false;
      void inspectLegacyDatabase(syncStats.userUid)
        .then((res) => {
          if (!cancelled) {
            setLegacyInspection(res.shouldPromptUser ? res : null);
          }
        })
        .catch(() => {
          if (!cancelled) setLegacyInspection(null);
        });
      return () => {
        cancelled = true;
      };
    } else {
      setLegacyInspection(null);
    }
  }, [syncStats.userUid]);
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
    const timer = window.setTimeout(() => {
      flushNavPersistence();
    }, 280);
    return () => window.clearTimeout(timer);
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

  const deferredLoadedRef = useRef(false);
  const deferredPromiseRef = useRef<Promise<void> | null>(null);
  const viewRef = useRef<AppView>(view);
  viewRef.current = view;
  const sheetDrugIdRef = useRef<string | null>(sheetDrugId);
  sheetDrugIdRef.current = sheetDrugId;

  const inFlightFavoriteIdsRef = useRef<Set<string>>(new Set());
  const inFlightMarketIdsRef = useRef<Set<string>>(new Set());
  const refreshGenerationRef = useRef(0);

  const ensureDeferredLoaded = useCallback(async (forceReload = false) => {
    if (!forceReload && deferredLoadedRef.current) return;
    if (!forceReload && deferredPromiseRef.current) return deferredPromiseRef.current;

    const promise = loadDeferredSnapshotDetails()
      .then((details) => {
        setSnapshot((prev) => ({
          ...prev,
          noteAttachments: details.noteAttachments,
          changeHistory: details.changeHistory,
          emergencySaleAudits: details.emergencySaleAudits,
          gpAttachments: details.gpAttachments,
        }));
        deferredLoadedRef.current = true;
      })
      .catch(() => {
        // Non-blocking deferred store read
      })
      .finally(() => {
        if (deferredPromiseRef.current === promise) {
          deferredPromiseRef.current = null;
        }
      });

    deferredPromiseRef.current = promise;
    return promise;
  }, []);

  const refreshData = useCallback(async () => {
    const gen = ++refreshGenerationRef.current;
    try {
      await seedInitialGeneralPharmacologyIfNeeded().catch(() => false);
      await runEnglishAutoCapMigrationIfNeeded().catch(() => null);
      const data = await loadCoreSnapshot();
      if (gen !== refreshGenerationRef.current) return;

      deferredLoadedRef.current = false;
      setSnapshot((prev) => ({
        ...data,
        // Keep previously loaded heavy stores visible until background/on-demand refresh completes
        noteAttachments: data.noteAttachments.length > 0 ? data.noteAttachments : prev.noteAttachments,
        changeHistory: data.changeHistory.length > 0 ? data.changeHistory : prev.changeHistory,
        emergencySaleAudits:
          data.emergencySaleAudits.length > 0 ? data.emergencySaleAudits : prev.emergencySaleAudits,
        gpAttachments: data.gpAttachments.length > 0 ? data.gpAttachments : prev.gpAttachments,
      }));
      setLoadError(null);

      const curView = viewRef.current;
      const needsDeferredNow =
        curView === 'notes' ||
        curView === 'general-pharmacology' ||
        curView === 'history' ||
        curView === 'drug-detail' ||
        curView === 'emergency-sales-log' ||
        Boolean(sheetDrugIdRef.current);

      if (needsDeferredNow) {
        void ensureDeferredLoaded(true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر قراءة قاعدة البيانات المحلية';
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, [ensureDeferredLoaded]);

  const refreshSingleDrug = useCallback(async (drugId: string) => {
    try {
      const { drug, alternatives } = await loadSingleDrugById(drugId);
      if (!drug) {
        await refreshData();
        return;
      }
      deferredLoadedRef.current = false;
      setSnapshot((prev) => {
        const exists = prev.drugs.some((d) => d.id === drugId);
        const nextDrugs = exists
          ? prev.drugs.map((d) => (d.id === drugId ? drug : d))
          : [drug, ...prev.drugs];

        const hasFav = prev.favorites.some((f) => f.drugId === drugId);
        let nextFavorites = prev.favorites;
        if (drug.isFavorite && !hasFav) {
          nextFavorites = [{ drugId, createdAt: new Date().toISOString() }, ...prev.favorites];
        } else if (!drug.isFavorite && hasFav) {
          nextFavorites = prev.favorites.filter((f) => f.drugId !== drugId);
        }

        const hasMarket = prev.marketAvailability.some((m) => m.drugId === drugId);
        let nextMarket = prev.marketAvailability;
        if (drug.isMarketAvailable && !hasMarket) {
          nextMarket = [{ drugId, createdAt: new Date().toISOString() }, ...prev.marketAvailability];
        } else if (!drug.isMarketAvailable && hasMarket) {
          nextMarket = prev.marketAvailability.filter((m) => m.drugId !== drugId);
        }

        return {
          ...prev,
          drugs: nextDrugs,
          alternatives: [
            ...prev.alternatives.filter(
              (a) => a.drugId !== drugId && a.alternativeDrugId !== drugId
            ),
            ...alternatives,
          ],
          favorites: nextFavorites,
          marketAvailability: nextMarket,
        };
      });
      if (
        viewRef.current === 'drug-detail' ||
        viewRef.current === 'history' ||
        Boolean(sheetDrugIdRef.current)
      ) {
        void ensureDeferredLoaded(true);
      }
    } catch {
      await refreshData();
    }
  }, [ensureDeferredLoaded, refreshData]);

  // Lightweight refresh for category link/unlink changes — reads ONLY categories store
  // (plus raw metadata rows for any updatedDrugIds) without reloading all drugs or images
  const refreshCategoriesOnly = useCallback(async (updatedDrugIds?: string[]) => {
    try {
      const db = await getDB();
      const ids = Array.isArray(updatedDrugIds) ? updatedDrugIds.filter(Boolean) : [];
      if (ids.length === 0) {
        const nextCategories = await db.getAll('categories');
        setSnapshot((prev) => ({
          ...prev,
          categories: nextCategories,
        }));
        return;
      }
      const [nextCategories, refreshedDrugRows] = await Promise.all([
        db.getAll('categories'),
        Promise.all(ids.map((id) => db.get('drugs', id))),
      ]);
      const updatedMap = new Map<string, NonNullable<(typeof refreshedDrugRows)[number]>>();
      for (const row of refreshedDrugRows) {
        if (row) updatedMap.set(row.id, row);
      }
      setSnapshot((prev) => ({
        ...prev,
        categories: nextCategories,
        drugs:
          updatedMap.size === 0
            ? prev.drugs
            : prev.drugs.map((d) => {
                const updated = updatedMap.get(d.id);
                if (!updated) return d;
                return {
                  ...d,
                  categoryId: updated.categoryId,
                  linkedCategoryIds: updated.linkedCategoryIds,
                  updatedAt: updated.updatedAt,
                };
              }),
      }));
    } catch {
      await refreshData();
    }
  }, [refreshData]);

  // Hydrate heavy deferred stores when navigating to secondary detail views or during browser idle
  useEffect(() => {
    if (loading) return;
    const needsDeferred =
      view === 'notes' ||
      view === 'general-pharmacology' ||
      view === 'history' ||
      view === 'drug-detail' ||
      view === 'emergency-sales-log' ||
      Boolean(sheetDrugId);

    if (needsDeferred) {
      void ensureDeferredLoaded();
      return;
    }

    if (deferredLoadedRef.current || typeof window === 'undefined') return;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const idleId = w.requestIdleCallback(() => void ensureDeferredLoaded(), { timeout: 2000 });
      return () => w.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(() => void ensureDeferredLoaded(), 900);
    return () => window.clearTimeout(timer);
  }, [loading, view, sheetDrugId, ensureDeferredLoaded]);

  // Trim unused blob object URLs gently on view transitions
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      clearUnusedBlobObjectUrls();
    }, 650);
    return () => window.clearTimeout(timer);
  }, [view]);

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
      onScopeChanged: (nextScope) => {
        setActiveDrugId(null);
        setEditingDrugId(null);
        setSheetDrugId(null);
        setSelectedCategoryId(null);
        setCompareIds([]);
        setCountryMarketUserScope(nextScope === 'guest' ? 'local_device' : nextScope);
        void refreshData();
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
      () => import('./views/CompaniesView'),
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

  // Non-blocking scheduled background price check (daily / weekly when enabled and online)
  const scheduledCheckLockRef = useRef(false);
  useEffect(() => {
    if (loading || !isOnline || snapshot.drugs.length === 0 || scheduledCheckLockRef.current) {
      return;
    }
    const cfg = getActiveCountryMarketSettings();
    if (!isScheduledPriceUpdateDue(cfg)) return;

    let cancelled = false;
    const runScheduled = async () => {
      if (cancelled || scheduledCheckLockRef.current) return;
      const latestCfg = getActiveCountryMarketSettings();
      if (!isScheduledPriceUpdateDue(latestCfg)) return;
      scheduledCheckLockRef.current = true;
      try {
        const candidates =
          latestCfg.scheduleTarget === 'missing_only'
            ? snapshot.drugs.filter((d) => !d.price || !d.price.trim())
            : snapshot.drugs;
        const batch = candidates.slice(0, 10);
        let updatedCount = 0;
        let pendingCount = 0;

        for (const drug of batch) {
          if (cancelled || (typeof navigator !== 'undefined' && navigator.onLine === false)) break;
          try {
            const [res, prevMeta] = await Promise.all([
              lookupSfdaPriceByBarcodeOrDrug({
                countryCode: latestCfg.countryCode,
                barcode: drug.barcode || '',
                brandName: drug.brandName,
                genericName: drug.genericName,
                strength: drug.strength,
                dosageForm: drug.dosageForm,
                packSize: drug.packSize,
                manufacturer: drug.manufacturer,
                source: latestCfg.preferredSource,
              }),
              getDrugSfdaMeta(drug.id),
            ]);

            const evaluated = evaluateSafePriceApplication({
              currentPrice: drug.price,
              currentCurrency: drug.currency,
              sfdaResult: res,
              previousMeta: prevMeta,
              autoApplyOfficialChange: false,
            });

            if (evaluated.action === 'auto_fill' && evaluated.candidatePriceStr) {
              await updateDrugPriceOnly(
                drug.id,
                evaluated.candidatePriceStr,
                res.currency,
                {
                  sourceName: res.sourceName,
                  priceType: evaluated.candidatePriceType,
                  sourceUrl: res.sourceUrl,
                  originalPrice: res.originalPrice || undefined,
                  discountPrice: res.discountPrice || undefined,
                  approvedAt: new Date().toISOString(),
                }
              );
              await saveDrugSfdaMeta(drug.id, evaluated.nextMeta);
              updatedCount++;
            } else {
              await saveDrugSfdaMeta(drug.id, evaluated.nextMeta);
              if (evaluated.action === 'confirm_update') pendingCount++;
            }
          } catch {
            // Keep per-drug errors non-fatal during idle check
          }
          await new Promise((r) => window.setTimeout(r, 250));
        }

        await saveCountryMarketSettings({
          lastScheduledRunAt: new Date().toISOString(),
          lastScheduledSummaryAr: `فحص ${batch.length} أدوية: حُدِّث ${updatedCount} · بانتظار المراجعة ${pendingCount}`,
        });

        if (updatedCount > 0 && !cancelled) {
          await refreshData();
        }
      } finally {
        scheduledCheckLockRef.current = false;
      }
    };

    const delayTimer = window.setTimeout(() => {
      if (cancelled) return;
      const w = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      if (typeof w.requestIdleCallback === 'function') {
        w.requestIdleCallback(() => void runScheduled(), { timeout: 6000 });
      } else {
        void runScheduled();
      }
    }, 5000);

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
    };
  }, [loading, isOnline, snapshot.drugs, refreshData]);

  const navigateToView = useCallback((targetView: AppView, opts?: { resetContext?: boolean }) => {
    setMobileMenuOpen(false);
    setSearchFocused(false);
    if (opts?.resetContext !== false) {
      setContextDrugId(null);
    }
    startTransition(() => {
      setView(targetView);
    });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const openDrugDetail = useCallback(
    (
      drugId: string,
      returnView:
        | 'drugs'
        | 'categories'
        | 'companies'
        | 'pregnancy-drugs'
        | 'pediatric-drugs'
        | 'antidotes' = 'drugs',
      categoryContextId: string | null = null
    ) => {
      setSheetDrugId(null);
      setSearchFocused(false);
      setMobileMenuOpen(false);
      setDrugDetailReturnView(returnView);
      setDrugDetailCategoryId(categoryContextId);
      startTransition(() => {
        setActiveDrugId(drugId);
        setView('drug-detail');
      });
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      const nowIso = new Date().toISOString();
      setSnapshot((prev) => ({
        ...prev,
        recentlyViewed: [
          { drugId, viewedAt: nowIso },
          ...prev.recentlyViewed.filter((r) => r.drugId !== drugId),
        ].slice(0, 30),
      }));
      void recordDrugView(drugId).catch(() => {});
    },
    []
  );

  const openDrugSheet = useCallback(
    (drugId: string) => {
      setSheetDrugId(drugId);
      setSearchFocused(false);
      setMobileMenuOpen(false);
      const nowIso = new Date().toISOString();
      setSnapshot((prev) => ({
        ...prev,
        recentlyViewed: [
          { drugId, viewedAt: nowIso },
          ...prev.recentlyViewed.filter((r) => r.drugId !== drugId),
        ].slice(0, 30),
      }));
      void recordDrugView(drugId).catch(() => {});
    },
    []
  );

  const openDrugForm = useCallback((options?: {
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
    setMobileMenuOpen(false);
    startTransition(() => {
      setView('drug-form');
    });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const openSmartEntryModal = useCallback((hasManualInput = false, initialBarcode?: string | null) => {
    setSmartEntryHasManualInput(hasManualInput);
    setSmartEntryInitialBarcode(initialBarcode ?? null);
    setSmartEntryOpen(true);
    setMobileMenuOpen(false);
  }, []);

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

  const handleToggleFavorite = useCallback(async (drugId: string) => {
    if (inFlightFavoriteIdsRef.current.has(drugId)) return;
    inFlightFavoriteIdsRef.current.add(drugId);

    const applyFavState = (nextFav: boolean) => {
      const nowIso = new Date().toISOString();
      setSnapshot((prev) => ({
        ...prev,
        drugs: prev.drugs.map((d) => (d.id === drugId ? { ...d, isFavorite: nextFav } : d)),
        favorites: nextFav
          ? prev.favorites.some((f) => f.drugId === drugId)
            ? prev.favorites
            : [{ drugId, createdAt: nowIso }, ...prev.favorites]
          : prev.favorites.filter((f) => f.drugId !== drugId),
      }));
    };

    let prevFav = false;
    setSnapshot((prev) => {
      const found = prev.drugs.find((d) => d.id === drugId);
      prevFav = Boolean(found?.isFavorite);
      const nextFav = !prevFav;
      const nowIso = new Date().toISOString();
      return {
        ...prev,
        drugs: prev.drugs.map((d) => (d.id === drugId ? { ...d, isFavorite: nextFav } : d)),
        favorites: nextFav
          ? prev.favorites.some((f) => f.drugId === drugId)
            ? prev.favorites
            : [{ drugId, createdAt: nowIso }, ...prev.favorites]
          : prev.favorites.filter((f) => f.drugId !== drugId),
      };
    });

    try {
      const actualFav = await toggleFavorite(drugId);
      applyFavState(actualFav);
    } catch {
      applyFavState(prevFav);
    } finally {
      inFlightFavoriteIdsRef.current.delete(drugId);
    }
  }, []);

  const handleToggleMarketAvailability = useCallback(async (drugId: string) => {
    if (inFlightMarketIdsRef.current.has(drugId)) return;
    inFlightMarketIdsRef.current.add(drugId);

    const applyMarketState = (nextAvail: boolean) => {
      const nowIso = new Date().toISOString();
      setSnapshot((prev) => ({
        ...prev,
        drugs: prev.drugs.map((d) => (d.id === drugId ? { ...d, isMarketAvailable: nextAvail } : d)),
        marketAvailability: nextAvail
          ? prev.marketAvailability.some((m) => m.drugId === drugId)
            ? prev.marketAvailability
            : [{ drugId, createdAt: nowIso }, ...prev.marketAvailability]
          : prev.marketAvailability.filter((m) => m.drugId !== drugId),
      }));
    };

    let prevAvail = false;
    setSnapshot((prev) => {
      const found = prev.drugs.find((d) => d.id === drugId);
      prevAvail = Boolean(found?.isMarketAvailable);
      const nextAvail = !prevAvail;
      const nowIso = new Date().toISOString();
      return {
        ...prev,
        drugs: prev.drugs.map((d) => (d.id === drugId ? { ...d, isMarketAvailable: nextAvail } : d)),
        marketAvailability: nextAvail
          ? prev.marketAvailability.some((m) => m.drugId === drugId)
            ? prev.marketAvailability
            : [{ drugId, createdAt: nowIso }, ...prev.marketAvailability]
          : prev.marketAvailability.filter((m) => m.drugId !== drugId),
      };
    });

    try {
      const actualAvail = await toggleDrugMarketAvailability(drugId);
      applyMarketState(actualAvail);
    } catch {
      applyMarketState(prevAvail);
    } finally {
      inFlightMarketIdsRef.current.delete(drugId);
    }
  }, []);

  const handleBulkSetMarketAvailability = useCallback(
    async (drugIds: string[], available: boolean) => {
      if (drugIds.length === 0) return;
      const idSet = new Set(drugIds);
      const nowIso = new Date().toISOString();
      setSnapshot((prev) => {
        const filteredMarket = prev.marketAvailability.filter((m) => !idSet.has(m.drugId));
        const addedMarket = available
          ? drugIds.map((drugId) => ({ drugId, createdAt: nowIso }))
          : [];
        return {
          ...prev,
          drugs: prev.drugs.map((d) =>
            idSet.has(d.id) ? { ...d, isMarketAvailable: available } : d
          ),
          marketAvailability: [...addedMarket, ...filteredMarket],
        };
      });
      try {
        await setDrugsMarketAvailabilityBulk(drugIds, available);
      } catch {
        await refreshData();
      }
    },
    [refreshData]
  );

  const handleToggleCompare = useCallback(
    (drugId: string) => {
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
    },
    [isDark]
  );

  const handleClearCompare = useCallback(() => {
    setCompareIds([]);
    void saveSyncedSettings({
      theme: isDark ? 'dark' : 'light',
      compareIds: [],
    });
  }, [isDark]);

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

  // Lazy global search index — only built when the user actually focuses/types in global search,
  // avoiding full-DB bilingual tokenization on startup and after every drug edit.
  const globalSearchActive = searchFocused || debouncedGlobalQuery.trim().length > 0;
  const globalDrugSuggestionIndex = useMemo(() => {
    if (!globalSearchActive) return [];
    return snapshot.drugs.map((d) => {
      const catNames = getCategoryPath(d.categoryId, snapshot.categories)
        .map((c) => `${c.nameAr} ${c.nameEn}`)
        .join(' ');
      const ings = d.ingredients.map((i) => i.name).join(' ');
      const extraBarcodes = (d.barcodes || []).map((b) => b.code).join(' ');
      const hay = `${d.brandName} ${d.genericName} ${ings} ${d.manufacturer} ${catNames} ${stripRichTextFormatting(d.indications)} ${d.barcode} ${extraBarcodes}`;
      return {
        drug: d,
        prepared: prepareBilingualSearchEntry(hay),
      };
    });
  }, [globalSearchActive, snapshot.drugs, snapshot.categories]);

  const globalCategorySuggestionIndex = useMemo(() => {
    if (!globalSearchActive) return [];
    return snapshot.categories.map((c) => ({
      cat: c,
      prepared: prepareBilingualSearchEntry(`${c.nameAr} ${c.nameEn}`),
    }));
  }, [globalSearchActive, snapshot.categories]);

  // Global live search suggestions (debounced)
  const searchSuggestions = useMemo(() => {
    const q = normalizeText(debouncedGlobalQuery);
    if (!q) return { drugs: [] as DrugFull[], categories: [] as typeof snapshot.categories };

    const preparedQuery = prepareBilingualQuery(debouncedGlobalQuery);
    const matchedDrugs = sortDrugsMarketAvailableFirst(
      globalDrugSuggestionIndex
        .filter((entry) => matchesPreparedBilingualQuery(entry.prepared, preparedQuery))
        .map((entry) => entry.drug)
    ).slice(0, 6);

    const matchedCats = globalCategorySuggestionIndex
      .filter((entry) => matchesPreparedBilingualQuery(entry.prepared, preparedQuery))
      .map((entry) => entry.cat)
      .slice(0, 4);

    return { drugs: matchedDrugs, categories: matchedCats };
  }, [debouncedGlobalQuery, globalDrugSuggestionIndex, globalCategorySuggestionIndex]);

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

  const activeBatchesCount = useMemo(
    () => snapshot.batches.filter((b) => b.status === 'active').length,
    [snapshot.batches]
  );

  const [companyDecisionsTick, setCompanyDecisionsTick] = useState(0);
  useEffect(() => {
    const onDecisionsChanged = () => setCompanyDecisionsTick((t) => t + 1);
    window.addEventListener(COMPANY_DECISIONS_CHANGED_EVENT, onDecisionsChanged);
    return () =>
      window.removeEventListener(COMPANY_DECISIONS_CHANGED_EVENT, onDecisionsChanged);
  }, []);

  // Independent Antidotes count badge + automatic reconciliation for pending links ONLY when drugs list changes
  const [antidotesCount, setAntidotesCount] = useState(0);
  const lastReconciledDrugsSigRef = useRef<string>('');
  useEffect(() => {
    let active = true;
    const loadCount = () => {
      void getAntidotesCount()
        .then((count) => {
          if (active) setAntidotesCount(count);
        })
        .catch(() => {});
    };
    loadCount();
    const unsub = subscribeAntidotesChange(loadCount);
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Independent Medical Abbreviations count badge
  const [medicalAbbreviationsCount, setMedicalAbbreviationsCount] = useState(0);
  useEffect(() => {
    let active = true;
    const loadCount = () => {
      void getMedicalAbbreviationsCount()
        .then((count) => {
          if (active) setMedicalAbbreviationsCount(count);
        })
        .catch(() => {});
    };
    loadCount();
    const unsub = subscribeMedicalAbbreviationsChange(loadCount);
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const drugsIdentitySig = useMemo(() => {
    if (snapshot.drugs.length === 0) return '';
    return `${snapshot.drugs.length}:${snapshot.drugs.map((d) => d.id).join(',')}`;
  }, [snapshot.drugs]);

  useEffect(() => {
    if (!drugsIdentitySig || drugsIdentitySig === lastReconciledDrugsSigRef.current) return;
    lastReconciledDrugsSigRef.current = drugsIdentitySig;
    void reconcileAndPersistPendingAntidotes(snapshot.drugs).catch(() => {});
  }, [drugsIdentitySig, snapshot.drugs]);

  // Deferred sidebar badge counts computed strictly during browser idle so opening icons,
  // launching the app, and editing drugs never wait on full clinical text scans.
  const [sidebarBadgeCounts, setSidebarBadgeCounts] = useState({
    companies: 0,
    pregnancy: 0,
    pediatric: 0,
  });

  useEffect(() => {
    if (snapshot.drugs.length === 0) {
      setSidebarBadgeCounts((prev) =>
        prev.companies === 0 && prev.pregnancy === 0 && prev.pediatric === 0
          ? prev
          : { companies: 0, pregnancy: 0, pediatric: 0 }
      );
      return;
    }

    let cancelled = false;
    const compute = () => {
      if (cancelled) return;
      const decisions = loadCompanyDecisions(syncStats.userUid);
      const companies = countUniqueManufacturerCompanies(snapshot.drugs, decisions);
      const pregnancy = buildTherapeuticPopulationIndex(
        snapshot.drugs,
        snapshot.categories,
        'pregnancy'
      ).uniqueCounts.eligible;
      const pediatric = buildTherapeuticPopulationIndex(
        snapshot.drugs,
        snapshot.categories,
        'pediatric'
      ).uniqueCounts.eligible;
      if (cancelled) return;
      setSidebarBadgeCounts((prev) =>
        prev.companies === companies && prev.pregnancy === pregnancy && prev.pediatric === pediatric
          ? prev
          : { companies, pregnancy, pediatric }
      );
    };

    const w =
      typeof window !== 'undefined'
        ? (window as Window & {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
            cancelIdleCallback?: (id: number) => void;
          })
        : null;

    if (w && typeof w.requestIdleCallback === 'function') {
      const idleId = w.requestIdleCallback(compute, { timeout: 2200 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(idleId);
      };
    }

    const timer = window.setTimeout(compute, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // companyDecisionsTick triggers recalculation after merge/split/alias edits
  }, [snapshot.drugs, snapshot.categories, syncStats.userUid, companyDecisionsTick]);

  const uniqueCompaniesCount = sidebarBadgeCounts.companies;
  const pregnancyEligibleCount = sidebarBadgeCounts.pregnancy;
  const pediatricEligibleCount = sidebarBadgeCounts.pediatric;

  const navItems = useMemo<
    Array<{
      id: AppView;
      label: string;
      icon: React.ReactNode;
      badge?: number;
    }>
  >(
    () => [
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
        id: 'companies',
        label: 'شركات الأدوية',
        icon: <Building2 className="w-4 h-4" />,
        badge: uniqueCompaniesCount || undefined,
      },
      {
        id: 'pregnancy-drugs',
        label: 'أدوية الحمل',
        icon: <HeartHandshake className="w-4 h-4" />,
        badge: pregnancyEligibleCount || undefined,
      },
      {
        id: 'pediatric-drugs',
        label: 'أدوية الأطفال (حتى 6 سنوات)',
        icon: <Baby className="w-4 h-4" />,
        badge: pediatricEligibleCount || undefined,
      },
      {
        id: 'interactions',
        label: 'فاحص التداخلات',
        icon: <ShieldAlert className="w-4 h-4" />,
        badge: snapshot.interactionRules.length || undefined,
      },
      {
        id: 'antidotes',
        label: 'الترياقات',
        icon: <ShieldPlus className="w-4 h-4" />,
        badge: antidotesCount || undefined,
      },
      {
        id: 'medical-abbreviations',
        label: 'الاختصارات الطبية',
        icon: <Languages className="w-4 h-4" />,
        badge: medicalAbbreviationsCount || undefined,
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
        badge: activeBatchesCount || undefined,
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
      {
        id: 'settings',
        label: 'الإعدادات والسوق الدوائي',
        icon: <Settings className="w-4 h-4" />,
      },
    ],
    [
      snapshot.gpTopics.length,
      snapshot.categories.length,
      snapshot.drugs.length,
      uniqueCompaniesCount,
      pregnancyEligibleCount,
      pediatricEligibleCount,
      antidotesCount,
      medicalAbbreviationsCount,
      snapshot.interactionRules.length,
      snapshot.alternatives.length,
      compareIds.length,
      activeBatchesCount,
      snapshot.notes.length,
      snapshot.favorites.length,
      snapshot.references.length,
      emergencyTodayCount,
      emergencyPendingCount,
    ]
  );

  const homeNavItem = useMemo(
    () => navItems.find((item) => item.id === SIDEBAR_HOME_ID) ?? null,
    [navItems]
  );

  const sidebarSections = useMemo(
    () => resolveSidebarGroupItemIds(navItems),
    [navItems]
  );

  // Stabilized view callbacks so React.memo views skip redundant re-renders
  const handleAddRootCategory = useCallback(
    () => setCategoryModal({ mode: 'create', parentId: null, levelMode: 'main' }),
    []
  );
  const handleOpenDrugFormRoot = useCallback(() => openDrugForm(), [openDrugForm]);
  const handleOpenSmartEntryRoot = useCallback(() => openSmartEntryModal(false), [openSmartEntryModal]);
  const handleOpenScannerRoot = useCallback(() => {
    unlockScannerAudio();
    setScannerOpen(true);
  }, []);
  const handleOpenBackupView = useCallback(() => navigateToView('backup'), [navigateToView]);
  const handleOpenCategoriesView = useCallback(
    (catId?: string) => {
      setSelectedCategoryId(catId || null);
      navigateToView('categories');
    },
    [navigateToView]
  );
  const handleOpenDrugsSearchView = useCallback(
    (q?: string) => {
      setFilters({ ...DEFAULT_FILTERS, query: q || '' });
      navigateToView('drugs');
    },
    [navigateToView]
  );
  const handleOpenFavoritesView = useCallback(() => navigateToView('favorites'), [navigateToView]);
  const handleOpenDashboardView = useCallback(() => navigateToView('dashboard'), [navigateToView]);
  const handleOpenCompaniesView = useCallback(() => {
    setSelectedCompanyKey(null);
    navigateToView('companies');
  }, [navigateToView]);
  const handleOpenDrugFromCompany = useCallback(
    (drugId: string) => openDrugDetail(drugId, 'companies'),
    [openDrugDetail]
  );
  const handleOpenDrugFromPregnancy = useCallback(
    (drugId: string) => openDrugDetail(drugId, 'pregnancy-drugs'),
    [openDrugDetail]
  );
  const handleOpenDrugFromPediatric = useCallback(
    (drugId: string) => openDrugDetail(drugId, 'pediatric-drugs'),
    [openDrugDetail]
  );
  const handleOpenDrugFromAntidotes = useCallback(
    (drugId: string) => openDrugDetail(drugId, 'antidotes'),
    [openDrugDetail]
  );
  const handleOpenDrugFromCategory = useCallback(
    (drugId: string, categoryContextId?: string | null) =>
      openDrugDetail(drugId, 'categories', categoryContextId ?? null),
    [openDrugDetail]
  );
  const handleOpenAlternativesView = useCallback(() => navigateToView('alternatives'), [navigateToView]);
  const handleOpenInteractionsView = useCallback(() => navigateToView('interactions'), [navigateToView]);
  const handleOpenExpiryView = useCallback(() => navigateToView('expiry'), [navigateToView]);
  const handleOpenReferencesView = useCallback(() => navigateToView('references'), [navigateToView]);
  const handleOpenEmergencyPosView = useCallback(() => navigateToView('emergency-pos'), [navigateToView]);
  const handleOpenEmergencySalesLogView = useCallback(
    () => navigateToView('emergency-sales-log'),
    [navigateToView]
  );
  const handleResetFilters = useCallback(() => setFilters(DEFAULT_FILTERS), []);
  const handleBrowseDrugsView = useCallback(() => navigateToView('drugs'), [navigateToView]);
  const handleCreateCategoryInTree = useCallback(
    (parentId: string | null, levelMode?: CategoryLevelMode) =>
      setCategoryModal({ mode: 'create', parentId, levelMode }),
    []
  );
  const handleEditCategory = useCallback(
    (category: Category) => setCategoryModal({ mode: 'edit', category }),
    []
  );
  const handleMoveCategory = useCallback(
    (category: Category) => setSmartMoveTarget({ category }),
    []
  );
  const handleMoveSelectedDrugs = useCallback(
    (category: Category, drugIds: string[], includeSubcategories: boolean) => {
      if (drugIds.length === 0) return;
      setSmartMoveTarget({
        category,
        initialMode: 'drugs-only',
        preselectedDrugIds: drugIds,
        includeSubcategories,
      });
    },
    []
  );
  const handleCopyCategory = useCallback(
    (category: Category) => setCopyCategoryTarget(category),
    []
  );
  const handleDeleteCategory = useCallback(
    (category: Category) => setCategoryModal({ mode: 'delete', category }),
    []
  );
  const handleReorderCategory = useCallback(
    async (categoryId: string, direction: 'up' | 'down') => {
      const changed = await reorderCategorySibling(categoryId, direction);
      if (changed) {
        await refreshData();
      }
    },
    [refreshData]
  );
  const handleAddDrugInCategory = useCallback(
    (catId: string | null) => openDrugForm({ categoryId: catId }),
    [openDrugForm]
  );

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigateToView('home')}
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

      <nav
        className="flex-1 px-3 py-4 space-y-2 overflow-y-auto overscroll-contain"
        aria-label="القائمة الجانبية الرئيسية"
      >
        {homeNavItem && (() => {
          const isHomeActive = view === homeNavItem.id;
          return (
            <div className="pb-2 mb-1 border-b border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => navigateToView(homeNavItem.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 min-h-[44px] rounded-xl text-[15px] font-bold transition-colors ${
                  isHomeActive
                    ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300'
                    : 'text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isHomeActive
                        ? 'bg-sky-100 dark:bg-sky-900/60 text-sky-600 dark:text-sky-300'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {homeNavItem.icon}
                  </span>
                  <span className="text-right leading-snug whitespace-normal break-words">
                    {homeNavItem.label}
                  </span>
                </span>
              </button>
            </div>
          );
        })()}

        {sidebarSections.map(({ group, items }) => {
          const isOpen = expandedSidebarGroups[group.id];
          const panelId = `sidebar-group-panel-${group.id}`;

          const groupMeta = (() => {
            switch (group.id) {
              case 'encyclopedia':
                return {
                  icon: <Library className="w-[18px] h-[18px]" />,
                  openBadge: 'bg-sky-100 dark:bg-sky-900/60 text-sky-700 dark:text-sky-300',
                  closedBadge: 'bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400',
                };
              case 'scientific':
                return {
                  icon: <FlaskConical className="w-[18px] h-[18px]" />,
                  openBadge: 'bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300',
                  closedBadge: 'bg-teal-50 dark:bg-teal-950/40 text-teal-600 dark:text-teal-400',
                };
              case 'sales':
                return {
                  icon: <ShoppingCart className="w-[18px] h-[18px]" />,
                  openBadge: 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300',
                  closedBadge: 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400',
                };
              case 'admin':
                return {
                  icon: <SlidersHorizontal className="w-[18px] h-[18px]" />,
                  openBadge: 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300',
                  closedBadge: 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400',
                };
            }
          })();

          return (
            <section
              key={group.id}
              className="rounded-xl border border-transparent transition-colors"
            >
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => handleToggleSidebarGroup(group.id)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2.5 min-h-[46px] rounded-xl text-[15px] font-bold transition-colors ${
                  isOpen
                    ? 'bg-slate-100/80 dark:bg-slate-800/75 text-slate-900 dark:text-white'
                    : 'text-slate-800 dark:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isOpen ? groupMeta.openBadge : groupMeta.closedBadge
                    }`}
                  >
                    {groupMeta.icon}
                  </span>
                  <span className="text-right leading-snug whitespace-normal break-words">
                    {group.label}
                  </span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 text-slate-400 dark:text-slate-500 transition-transform duration-200 ease-out ${
                    isOpen ? 'rotate-0 text-slate-600 dark:text-slate-300' : 'rotate-90'
                  }`}
                  aria-hidden="true"
                />
              </button>

              <div
                id={panelId}
                aria-hidden={!isOpen}
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                  isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                }`}
              >
                <div className="overflow-hidden min-h-0">
                  <div className="mr-4 pr-2.5 mt-1 mb-1 border-r border-slate-200 dark:border-slate-800 space-y-0.5">
                    {items.map((item) => {
                      const isActive =
                        view === item.id ||
                        (item.id === 'drugs' &&
                          (view === 'drug-detail' || view === 'drug-form'));
                      return (
                        <button
                          key={item.id}
                          type="button"
                          tabIndex={isOpen ? 0 : -1}
                          onClick={() => navigateToView(item.id)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 min-h-[40px] rounded-xl text-[13px] font-medium transition-colors ${
                            isActive
                              ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-semibold'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <span className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span
                              className={`mt-0.5 shrink-0 ${
                                isActive
                                  ? 'text-sky-600 dark:text-sky-400'
                                  : 'text-slate-400 dark:text-slate-500'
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
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <button
          type="button"
          onClick={() => {
            unlockScannerAudio();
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
                  navigateToView('drugs');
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
                    onClick={() => {
                      unlockScannerAudio();
                      setScannerOpen(true);
                    }}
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
                        navigateToView('drugs');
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

              {/* Dedicated Local Workspace / Optional Sync Button (Mobile + Desktop) */}
              <button
                type="button"
                onClick={() => setSyncModalOpen(true)}
                className={`relative flex items-center justify-center gap-1.5 w-8 h-9 sm:w-auto sm:h-10 sm:px-3 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  syncStats.accountMismatch
                    ? 'border-rose-300 dark:border-rose-700 bg-rose-50/80 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50'
                    : !syncStats.syncEnabled
                      ? 'border-slate-300 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/80'
                      : syncStats.syncPaused
                        ? 'border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                        : syncStats.state === 'synced'
                          ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                          : syncStats.state === 'syncing'
                            ? 'border-sky-300 dark:border-sky-700 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                            : syncStats.state === 'error'
                              ? 'border-rose-300 dark:border-rose-700 bg-rose-50/80 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50'
                              : 'border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                }`}
                title={
                  syncStats.accountMismatch
                    ? 'تم تسجيل الدخول بحساب مختلف عن حساب المزامنة المرتبط بهذا الجهاز'
                    : !syncStats.syncEnabled
                      ? 'وضع التخزين المحلي المستقل — اضغط لتسجيل الدخول أو تفعيل المزامنة الاختيارية'
                      : syncStats.syncPaused
                        ? 'المزامنة متوقفة مؤقتاً'
                        : 'حالة المزامنة السحابية الاختيارية'
                }
                aria-label="التخزين المحلي والمزامنة"
              >
                {syncStats.accountMismatch ? (
                  <>
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">حساب مختلف</span>
                  </>
                ) : !syncStats.syncEnabled ? (
                  <>
                    <CloudOff className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">محلي</span>
                  </>
                ) : syncStats.syncPaused ? (
                  <>
                    <CloudOff className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">متوقفة</span>
                  </>
                ) : (
                  <>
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
                  </>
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
          {!loading &&
            syncStats.userUid &&
            legacyInspection?.shouldPromptUser &&
            legacyBannerDismissedUid !== syncStats.userUid && (
              <LegacyMigrationBanner
                targetUid={syncStats.userUid}
                userEmail={syncStats.userEmail}
                inspection={legacyInspection}
                onDismiss={() => setLegacyBannerDismissedUid(syncStats.userUid)}
                onMigrated={async () => {
                  setLegacyInspection(null);
                  await refreshData();
                }}
              />
            )}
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
                  onAddCategory={handleAddRootCategory}
                  onAddDrug={handleOpenDrugFormRoot}
                  onOpenSmartEntry={handleOpenSmartEntryRoot}
                  onOpenScanner={handleOpenScannerRoot}
                  onOpenBackup={handleOpenBackupView}
                  onOpenCategories={handleOpenCategoriesView}
                  onOpenDrugsSearch={handleOpenDrugsSearchView}
                  onOpenDrugDetail={openDrugDetail}
                  onOpenFullSheet={openDrugSheet}
                  onOpenFavorites={handleOpenFavoritesView}
                  onOpenDashboard={handleOpenDashboardView}
                  onOpenCompanies={handleOpenCompaniesView}
                  onOpenAlternatives={handleOpenAlternativesView}
                  onOpenInteractions={handleOpenInteractionsView}
                  onOpenExpiry={handleOpenExpiryView}
                  onOpenReferences={handleOpenReferencesView}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleCompare={handleToggleCompare}
                  onToggleMarketAvailable={handleToggleMarketAvailability}
                  onOpenEmergencyPos={handleOpenEmergencyPosView}
                  onOpenEmergencySalesLog={handleOpenEmergencySalesLogView}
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
                  onNavigate={(targetView) => navigateToView(targetView)}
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
                  changeHistory={snapshot.changeHistory}
                  selectedCategoryId={selectedCategoryId}
                  compareIds={compareIds}
                  onSelectCategory={setSelectedCategoryId}
                  onCreateCategory={handleCreateCategoryInTree}
                  onEditCategory={handleEditCategory}
                  onMoveCategory={handleMoveCategory}
                  onMoveSelectedDrugs={handleMoveSelectedDrugs}
                  selectionResetToken={moveSelectionResetToken}
                  onCopyCategory={handleCopyCategory}
                  onDeleteCategory={handleDeleteCategory}
                  onReorderCategory={handleReorderCategory}
                  onAddDrugInCategory={handleAddDrugInCategory}
                  onOpenDrug={handleOpenDrugFromCategory}
                  onOpenFullSheet={openDrugSheet}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleCompare={handleToggleCompare}
                  onToggleMarketAvailable={handleToggleMarketAvailability}
                  onLinksChanged={refreshCategoriesOnly}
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
                  onResetFilters={handleResetFilters}
                  onAddDrug={handleOpenDrugFormRoot}
                  onOpenSmartEntry={handleOpenSmartEntryRoot}
                  onOpenDrug={openDrugDetail}
                  onOpenFullSheet={openDrugSheet}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleCompare={handleToggleCompare}
                  onToggleMarketAvailable={handleToggleMarketAvailability}
                  onBulkSetMarketAvailable={handleBulkSetMarketAvailability}
                  onDataChanged={refreshData}
                />
              )}

              {view === 'companies' && (
                <CompaniesView
                  drugs={snapshot.drugs}
                  batches={snapshot.batches}
                  categories={snapshot.categories}
                  scopeUid={syncStats.userUid}
                  selectedCompanyKey={selectedCompanyKey}
                  onSelectCompanyKey={setSelectedCompanyKey}
                  onOpenDrug={handleOpenDrugFromCompany}
                />
              )}

              {view === 'pregnancy-drugs' && (
                <TherapeuticEncyclopediaView
                  population="pregnancy"
                  drugs={snapshot.drugs}
                  categories={snapshot.categories}
                  onOpenDrug={handleOpenDrugFromPregnancy}
                />
              )}

              {view === 'pediatric-drugs' && (
                <TherapeuticEncyclopediaView
                  population="pediatric"
                  drugs={snapshot.drugs}
                  categories={snapshot.categories}
                  onOpenDrug={handleOpenDrugFromPediatric}
                />
              )}

              {view === 'antidotes' && (
                <AntidotesView
                  drugs={snapshot.drugs}
                  categories={snapshot.categories}
                  onOpenDrug={handleOpenDrugFromAntidotes}
                />
              )}

              {view === 'medical-abbreviations' && <MedicalAbbreviationsView />}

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
                    await refreshSingleDrug(savedId);
                    openDrugDetail(savedId);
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
                  currentCategoryId={drugDetailCategoryId}
                  notes={snapshot.notes}
                  history={snapshot.changeHistory}
                  batches={snapshot.batches}
                  references={snapshot.references}
                  isCompared={compareIds.includes(activeDrug.id)}
                  onBack={() => setView(drugDetailReturnView)}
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
                  onOpenCategory={handleOpenCategoriesView}
                  onBrowseDrugs={handleBrowseDrugsView}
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

              {view === 'settings' && (
                <SettingsView
                  userLabel={syncStats.userEmail || 'المستخدم المحلي على هذا الجهاز'}
                  userUid={syncStats.userUid}
                  drugsCount={snapshot.drugs.length}
                  missingPriceCount={
                    snapshot.drugs.filter((d) => !d.price || !d.price.trim()).length
                  }
                  onOpenBatchPriceUpdate={(initialScope) =>
                    setSettingsBatchModal({ open: true, initialScope })
                  }
                  onOpenDrugsSearch={handleBrowseDrugsView}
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

      {settingsBatchModal.open && (
        <LazyModalBoundary
          onClose={() => setSettingsBatchModal((s) => ({ ...s, open: false }))}
        >
          <Suspense
            fallback={
              <ModalLoadingFallback
                onClose={() => setSettingsBatchModal((s) => ({ ...s, open: false }))}
              />
            }
          >
            <BatchSfdaPriceModal
              open={settingsBatchModal.open}
              drugs={snapshot.drugs}
              initialScope={settingsBatchModal.initialScope}
              onClose={() => setSettingsBatchModal((s) => ({ ...s, open: false }))}
              onDataChanged={refreshData}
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

      {copyCategoryTarget && (
        <LazyModalBoundary onClose={() => setCopyCategoryTarget(null)}>
          <Suspense fallback={<ModalLoadingFallback onClose={() => setCopyCategoryTarget(null)} />}>
            <CopyCategoryModal
              open={Boolean(copyCategoryTarget)}
              sourceCategory={copyCategoryTarget}
              categories={snapshot.categories}
              drugs={snapshot.drugs}
              onClose={() => setCopyCategoryTarget(null)}
              onCopied={async (result) => {
                if (result.copiedDrugsCount > 0) {
                  await refreshData();
                } else {
                  await refreshCategoriesOnly();
                }
                setSelectedCategoryId(result.newRootCategoryId);
                setUndoToast(
                  result.copiedDrugsCount > 0
                    ? `تم إنشاء التصنيف وربط ${result.copiedDrugsCount} دواء مختار فقط دون تكرار البيانات أو الصور.`
                    : 'تم إنشاء التصنيف المستقل بنجاح دون نقل أي أدوية تلقائياً.'
                );
              }}
              onLinkedExisting={async (memberIds, linkedDrugCount = 0) => {
                if (linkedDrugCount > 0) {
                  await refreshData();
                  setUndoToast(
                    `تم ربط ${linkedDrugCount} دواء مختار بالتصنيف الجديد بنجاح دون تكرار البيانات أو الصور أو التأثير على بقية الأدوية.`
                  );
                } else {
                  await refreshCategoriesOnly();
                  setUndoToast(
                    `تم ربط التصنيفين (${memberIds.length}) بشكل مستقل دون نقل أو ربط أي أدوية تلقائياً.`
                  );
                }
              }}
            />
          </Suspense>
        </LazyModalBoundary>
      )}

      {smartMoveTarget && (
        <LazyModalBoundary onClose={() => setSmartMoveTarget(null)}>
          <Suspense fallback={<ModalLoadingFallback onClose={() => setSmartMoveTarget(null)} />}>
            <SmartMoveModal
              open={Boolean(smartMoveTarget)}
              sourceCategory={smartMoveTarget.category}
              initialMode={smartMoveTarget.initialMode}
              preselectedDrugIds={smartMoveTarget.preselectedDrugIds}
              includeSubcategories={smartMoveTarget.includeSubcategories}
              categories={snapshot.categories}
              drugs={snapshot.drugs}
              onClose={() => setSmartMoveTarget(null)}
              onSuccess={async (info) => {
                await refreshData();
                if (info.mode === 'drugs-only') {
                  setMoveSelectionResetToken((t) => t + 1);
                }
                setUndoToast(info.message);
              }}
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
      <ViewportScrollbar />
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
