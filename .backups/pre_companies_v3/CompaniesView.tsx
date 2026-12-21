import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  GitMerge,
  RotateCcw,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import type { Category, DrugBatch, DrugFull } from '../types/pharmacology';
import {
  buildCompaniesIndex,
  filterAndSortCompanies,
  filterAndSortCompanyDrugs,
  formatArabicDrugCount,
  formatCompanyRoleAr,
  formatCompanyRoleCountAr,
  getCompanyDrugCategoryLabel,
  type CompanyDrugSortMode,
  type CompanyRole,
  type CompanyRoleFilter,
  type CompanySortMode,
} from '../utils/companiesEngine';
import {
  addCompanyMergeRule,
  addRejectedCompanyPair,
  loadCompanyDecisions,
  removeCompanyMergeRule,
  removeRejectedCompanyPair,
  saveCompanyDecisions,
  type CompanyUserDecisions,
} from '../utils/companyDecisionsStorage';
import { BlobImage } from '../components/BlobImage';

interface CompaniesViewProps {
  drugs: DrugFull[];
  batches: DrugBatch[];
  categories: Category[];
  scopeUid?: string | null;
  selectedCompanyKey: string | null;
  onSelectCompanyKey: (key: string | null) => void;
  onOpenDrug: (drugId: string) => void;
}

const COMPANIES_PAGE_STEP = 48;
const COMPANY_DRUGS_PAGE_STEP = 36;

interface CompanyDrugCardProps {
  drug: DrugFull;
  categoryLabel: string;
  onOpenDrug: (drugId: string) => void;
}

const CompanyDrugCard: React.FC<CompanyDrugCardProps> = React.memo(
  ({ drug, categoryLabel, onOpenDrug }) => {
    const [imageBroken, setImageBroken] = useState(false);

    const primaryImage = useMemo(() => {
      if (!Array.isArray(drug.images) || drug.images.length === 0) return null;
      return (
        drug.images.find((img) => img.isPrimary && img.blob) ||
        drug.images.find((img) => Boolean(img.blob)) ||
        null
      );
    }, [drug.images]);

    useEffect(() => {
      setImageBroken(false);
    }, [primaryImage?.id]);

    const showImage = Boolean(primaryImage?.blob && !imageBroken);
    const displayBrand =
      (drug.brandName || '').trim() || (drug.genericName || '').trim() || 'دواء بدون اسم';
    const showGeneric =
      Boolean((drug.genericName || '').trim()) &&
      (drug.genericName || '').trim().toLowerCase() !== displayBrand.toLowerCase();

    const specLine = [drug.strength?.trim(), drug.dosageForm?.trim()].filter(Boolean).join(' · ');
    const priceLabel = drug.price?.trim()
      ? `${drug.price.trim()}${drug.currency?.trim() && !drug.price.includes(drug.currency) ? ` ${drug.currency.trim()}` : ''}`
      : '';
    const footerParts = [categoryLabel, priceLabel].filter(Boolean);

    return (
      <button
        type="button"
        onClick={() => onOpenDrug(drug.id)}
        className="w-full text-right bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500 dark:hover:border-sky-500 rounded-2xl p-3.5 sm:p-4 transition-colors flex items-start gap-3.5 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 group"
      >
        {showImage && (
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 border border-slate-200/70 dark:border-slate-700/70">
            <BlobImage
              blob={primaryImage?.blob}
              alt={displayBrand}
              lazy
              hideFallback
              onImageError={() => setImageBroken(true)}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <h3
              dir="auto"
              className="text-sm sm:text-base font-bold text-slate-900 dark:text-white group-hover:text-sky-700 dark:group-hover:text-sky-400 transition-colors leading-snug break-words"
            >
              {displayBrand}
            </h3>
            <ChevronLeft className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-sky-600 dark:group-hover:text-sky-400 shrink-0 mt-1 transition-colors" />
          </div>

          {showGeneric && (
            <p dir="auto" className="text-xs text-slate-600 dark:text-slate-300 truncate">
              {drug.genericName.trim()}
            </p>
          )}

          {specLine && (
            <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {specLine}
            </p>
          )}

          {footerParts.length > 0 && (
            <p className="pt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              {footerParts.map((part, idx) => (
                <React.Fragment key={`${part}-${idx}`}>
                  {idx > 0 && (
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                      ·
                    </span>
                  )}
                  <span
                    className={
                      idx === footerParts.length - 1 && priceLabel
                        ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                        : ''
                    }
                  >
                    {part}
                  </span>
                </React.Fragment>
              ))}
            </p>
          )}
        </div>
      </button>
    );
  }
);

CompanyDrugCard.displayName = 'CompanyDrugCard';

const CompaniesViewInner: React.FC<CompaniesViewProps> = ({
  drugs,
  batches,
  categories,
  scopeUid,
  selectedCompanyKey,
  onSelectCompanyKey,
  onOpenDrug,
}) => {
  // User-isolated merge/reject decisions (NEVER mutates any Drug record)
  const [decisions, setDecisions] = useState<CompanyUserDecisions>(() =>
    loadCompanyDecisions(scopeUid)
  );

  // Reload isolated decisions whenever active account scope changes
  useEffect(() => {
    setDecisions(loadCompanyDecisions(scopeUid));
  }, [scopeUid]);

  const commitDecisions = useCallback(
    (next: CompanyUserDecisions) => {
      setDecisions(next);
      saveCompanyDecisions(next, scopeUid);
    },
    [scopeUid]
  );

  const [companyQuery, setCompanyQuery] = useState('');
  const [companySort, setCompanySort] = useState<CompanySortMode>('alpha');
  const [roleFilter, setRoleFilter] = useState<CompanyRoleFilter>('all');
  const [visibleCompaniesCount, setVisibleCompaniesCount] = useState(COMPANIES_PAGE_STEP);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [showDecisionHistory, setShowDecisionHistory] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const [drugQuery, setDrugQuery] = useState('');
  const [drugSort, setDrugSort] = useState<CompanyDrugSortMode>('brand');
  const [activeCompanyRoleTab, setActiveCompanyRoleTab] = useState<CompanyRoleFilter>('all');
  const [visibleDrugsCount, setVisibleDrugsCount] = useState(COMPANY_DRUGS_PAGE_STEP);

  const flashToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 3200);
  }, []);

  const index = useMemo(
    () => buildCompaniesIndex(drugs, { batches, decisions }),
    [drugs, batches, decisions]
  );

  // Preserve lightweight historical record for companies that previously existed
  // so deleting a company's last drug never silently erases its alias/merge history.
  useEffect(() => {
    if (index.companies.length === 0) return;
    let changed = false;
    const nextHistory = { ...decisions.history };
    const nowIso = new Date().toISOString();
    for (const c of index.companies) {
      const prev = nextHistory[c.key];
      const sameName = prev && prev.displayName === c.displayName;
      const sameAliases = prev && prev.aliases.length === c.aliases.length;
      if (!prev || !sameName || !sameAliases) {
        nextHistory[c.key] = {
          companyId: c.companyId,
          key: c.key,
          displayName: c.displayName,
          aliases: c.aliases,
          countries: c.countries,
          roles: c.roles,
          lastSeenAt: nowIso,
        };
        changed = true;
      }
    }
    if (changed) {
      const next: CompanyUserDecisions = { ...decisions, history: nextHistory };
      saveCompanyDecisions(next, scopeUid);
    }
    // Intentionally sync only when index changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index.companies, scopeUid]);

  const activeCompany = selectedCompanyKey
    ? index.companyMap.get(selectedCompanyKey) || null
    : null;

  useEffect(() => {
    if (selectedCompanyKey && !index.companyMap.has(selectedCompanyKey)) {
      onSelectCompanyKey(null);
    }
  }, [selectedCompanyKey, index.companyMap, onSelectCompanyKey]);

  useEffect(() => {
    setDrugQuery('');
    setActiveCompanyRoleTab('all');
    setVisibleDrugsCount(COMPANY_DRUGS_PAGE_STEP);
  }, [selectedCompanyKey]);

  useEffect(() => {
    setVisibleCompaniesCount(COMPANIES_PAGE_STEP);
  }, [companyQuery, companySort, roleFilter]);

  useEffect(() => {
    setVisibleDrugsCount(COMPANY_DRUGS_PAGE_STEP);
  }, [drugQuery, drugSort, activeCompanyRoleTab]);

  const filteredCompanies = useMemo(
    () => filterAndSortCompanies(index.companies, companyQuery, companySort, roleFilter),
    [index.companies, companyQuery, companySort, roleFilter]
  );

  const visibleCompanies = useMemo(
    () => filteredCompanies.slice(0, visibleCompaniesCount),
    [filteredCompanies, visibleCompaniesCount]
  );

  const activeCompanyDrugsSource = useMemo(() => {
    if (!activeCompany) return [];
    if (activeCompanyRoleTab === 'all') return activeCompany.drugs;
    return activeCompany.drugsByRole[activeCompanyRoleTab] || [];
  }, [activeCompany, activeCompanyRoleTab]);

  const activeCompanyDrugs = useMemo(
    () => filterAndSortCompanyDrugs(activeCompanyDrugsSource, categories, drugQuery, drugSort),
    [activeCompanyDrugsSource, categories, drugQuery, drugSort]
  );

  const visibleCompanyDrugs = useMemo(
    () => activeCompanyDrugs.slice(0, visibleDrugsCount),
    [activeCompanyDrugs, visibleDrugsCount]
  );

  const categoryLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      map.set(c.id, getCompanyDrugCategoryLabel(c.id, categories));
    }
    return map;
  }, [categories]);

  const handleAcceptMerge = (primaryKey: string, mergedKey: string, primaryName: string, mergedName: string) => {
    const next = addCompanyMergeRule(decisions, {
      primaryKey,
      mergedKey,
      primaryName,
      mergedName,
    });
    commitDecisions(next);
    flashToast(`تم دمج «${mergedName}» تحت «${primaryName}» دون تعديل ملفات الأدوية.`);
  };

  const handleRejectPair = (pairId: string, nameA: string, nameB: string) => {
    const next = addRejectedCompanyPair(decisions, { pairId, nameA, nameB });
    commitDecisions(next);
    flashToast(`تم استبعاد المقترح بين «${nameA}» و«${nameB}».`);
  };

  const handleUndoMerge = (ruleId: string, mergedName: string) => {
    const next = removeCompanyMergeRule(decisions, ruleId);
    commitDecisions(next);
    flashToast(`تم التراجع عن دمج «${mergedName}».`);
  };

  const handleRestoreRejectedPair = (pairId: string) => {
    const next = removeRejectedCompanyPair(decisions, pairId);
    commitDecisions(next);
    flashToast('تمت إعادة المقترح إلى قائمة المراجعة.');
  };

  const totalPendingDecisions = index.similarPairs.length;
  const totalSavedDecisions = decisions.merges.length + decisions.rejectedPairIds.length;

  // ---------------------------------------------------------------------------
  // COMPANY PROFILE PAGE
  // ---------------------------------------------------------------------------
  if (activeCompany) {
    const companyMergeRules = decisions.merges.filter((m) =>
      activeCompany.userMergedRuleIds.includes(m.id)
    );
    const countryLabel =
      activeCompany.countries.length > 0
        ? activeCompany.countries.join('، ')
        : 'دولة غير محددة';
    const roleNamesLabel = activeCompany.roles.map(formatCompanyRoleCountAr).join(' · ');

    return (
      <div className="space-y-5">
        {toastMsg && (
          <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
            <span>{toastMsg}</span>
            <button type="button" onClick={() => setToastMsg('')} aria-label="إغلاق">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Company Profile Header */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-start gap-3.5 min-w-0 flex-1">
              <div className="w-14 h-14 rounded-2xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200/80 dark:border-sky-800/70 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
                <Building2 className="w-7 h-7" />
              </div>

              <div className="min-w-0 space-y-1.5 flex-1">
                <h1
                  dir="auto"
                  className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight break-words"
                >
                  {activeCompany.displayName}
                </h1>

                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-bold text-sky-700 dark:text-sky-400">
                    {formatArabicDrugCount(activeCompany.drugCount)}
                  </span>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                  <span>{countryLabel}</span>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                  <span>{roleNamesLabel}</span>
                </p>

                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                  {activeCompany.officialName && activeCompany.officialName !== activeCompany.displayName && (
                    <span>الاسم الرسمي: {activeCompany.officialName}</span>
                  )}
                  <span className="font-mono" dir="ltr">
                    ID: {activeCompany.companyId}
                  </span>
                  {activeCompany.categoryCount > 0 && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {activeCompany.categoryCount === 1
                          ? 'تصنيف دوائي واحد'
                          : activeCompany.categoryCount === 2
                            ? 'تصنيفان دوائيان'
                            : `${activeCompany.categoryCount} تصنيفات دوائية`}
                      </span>
                    </>
                  )}
                </div>

                {activeCompany.aliases.length > 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 break-words" dir="auto">
                    الأسماء البديلة المرتبطة: {activeCompany.aliases.join(' · ')}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onSelectCompanyKey(null)}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors shrink-0 whitespace-nowrap"
            >
              <ArrowRight className="w-4 h-4 shrink-0" />
              <span>رجوع للشركات</span>
            </button>
          </div>

          {/* Undo Merge Strip if user previously merged into this company */}
          {companyMergeRules.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">عمليات دمج معتمدة:</span>
              {companyMergeRules.map((rule) => (
                <button
                  key={rule.id}
                  type="button"
                  onClick={() => handleUndoMerge(rule.id, rule.mergedName)}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/60 font-semibold transition-colors"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>تراجع عن دمج «{rule.mergedName}»</span>
                </button>
              ))}
            </div>
          )}

          {/* Role Filter Tabs (only shown when company genuinely has >1 role) */}
          {activeCompany.roles.length > 1 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveCompanyRoleTab('all')}
                className={`h-9 px-3.5 rounded-xl text-xs font-semibold tabular-nums transition-colors ${
                  activeCompanyRoleTab === 'all'
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                الكل ({activeCompany.drugCount})
              </button>
              {activeCompany.roles.map((r: CompanyRole) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setActiveCompanyRoleTab(r)}
                  className={`h-9 px-3.5 rounded-xl text-xs font-semibold tabular-nums transition-colors ${
                    activeCompanyRoleTab === r
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {formatCompanyRoleAr(r)} ({activeCompany.roleCounts[r]})
                </button>
              ))}
            </div>
          )}

          {/* Search & Sort inside Company */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={drugQuery}
                onChange={(e) => setDrugQuery(e.target.value)}
                placeholder="ابحث داخل أدوية هذه الشركة..."
                className="w-full h-11 pr-10 pl-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none"
              />
              {drugQuery && (
                <button
                  type="button"
                  onClick={() => setDrugQuery('')}
                  aria-label="مسح البحث"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <select
              value={drugSort}
              onChange={(e) => setDrugSort(e.target.value as CompanyDrugSortMode)}
              aria-label="ترتيب أدوية الشركة"
              className="h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500 shrink-0"
            >
              <option value="brand">ترتيب: الاسم التجاري (أبجدياً)</option>
              <option value="generic">ترتيب: الاسم العلمي</option>
              <option value="newest">ترتيب: الأحدث تعديلاً</option>
              <option value="price_asc">ترتيب: السعر (الأقل أولاً)</option>
              <option value="price_desc">ترتيب: السعر (الأعلى أولاً)</option>
            </select>
          </div>
        </section>

        {/* Cross-category Drugs Grid */}
        {activeCompanyDrugs.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl py-12 px-6 text-center space-y-2">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
              لا توجد أدوية مطابقة للبحث داخل هذه الشركة
            </p>
            <button
              type="button"
              onClick={() => {
                setDrugQuery('');
                setActiveCompanyRoleTab('all');
              }}
              className="inline-flex items-center h-9 px-4 rounded-xl text-xs font-semibold text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40"
            >
              عرض جميع أدوية الشركة
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {visibleCompanyDrugs.map((drug) => (
                <CompanyDrugCard
                  key={drug.id}
                  drug={drug}
                  categoryLabel={drug.categoryId ? categoryLabelMap.get(drug.categoryId) || '' : ''}
                  onOpenDrug={onOpenDrug}
                />
              ))}
            </div>

            {activeCompanyDrugs.length > visibleDrugsCount && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setVisibleDrugsCount((c) => c + COMPANY_DRUGS_PAGE_STEP)}
                  className="h-10 px-6 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 tabular-nums transition-colors"
                >
                  عرض المزيد ({activeCompanyDrugs.length - visibleDrugsCount} متبقي)
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // COMPANIES DIRECTORY — 2-COLUMN LARGE SQUARE TILE GRID ON MOBILE
  // ---------------------------------------------------------------------------
  const hasMarketing = index.totalsByRole.marketing > 0;
  const hasDistributor = index.totalsByRole.distributor > 0;
  const showRoleFilters = hasMarketing || hasDistributor;

  return (
    <div className="space-y-4 sm:space-y-5">
      {toastMsg && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span>{toastMsg}</span>
          <button type="button" onClick={() => setToastMsg('')} aria-label="إغلاق">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sleek Compact Header + Smart Search + Sort */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200/80 dark:border-sky-800/70 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Building2 className="w-5.5 h-5.5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                شركات الأدوية
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>{index.companies.length} شركة</span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                <span>{formatArabicDrugCount(index.totalLinkedDrugs)}</span>
                {index.unassignedDrugCount > 0 && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span>{index.unassignedDrugCount} بدون شركة</span>
                  </>
                )}
              </p>
            </div>
          </div>

          {(totalPendingDecisions > 0 || totalSavedDecisions > 0) && (
            <button
              type="button"
              onClick={() => setReviewOpen((v) => !v)}
              className="inline-flex items-center justify-center gap-2 h-10 px-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100/70 dark:hover:bg-amber-950/50 text-xs font-bold text-amber-900 dark:text-amber-200 transition-colors shrink-0 whitespace-nowrap"
            >
              {totalPendingDecisions > 0 ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : (
                <GitMerge className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              )}
              <span className="tabular-nums">
                {totalPendingDecisions > 0
                  ? `مراجعة المطابقات (${totalPendingDecisions})`
                  : `سجل الدمج (${totalSavedDecisions})`}
              </span>
              {reviewOpen ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>
          )}
        </div>

        {/* Search + Sort Row */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={companyQuery}
              onChange={(e) => setCompanyQuery(e.target.value)}
              placeholder="ابحث بالاسم العربي أو الإنجليزي، المختصر، أو الدولة..."
              className="w-full h-11 pr-10 pl-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none"
            />
            {companyQuery && (
              <button
                type="button"
                onClick={() => setCompanyQuery('')}
                aria-label="مسح البحث"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <select
            value={companySort}
            onChange={(e) => setCompanySort(e.target.value as CompanySortMode)}
            aria-label="ترتيب الشركات"
            className="h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500 shrink-0"
          >
            <option value="alpha">ترتيب: أبجدياً</option>
            <option value="count_desc">ترتيب: عدد الأدوية</option>
            <option value="country">ترتيب: الدولة</option>
          </select>
        </div>

        {/* Role Filter Tabs (strictly separated: manufacturer / marketing / distributor) */}
        {showRoleFilters && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setRoleFilter('all')}
              className={`h-9 px-3 rounded-xl text-xs font-semibold tabular-nums transition-colors ${
                roleFilter === 'all'
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              الكل ({index.companies.length})
            </button>
            <button
              type="button"
              onClick={() => setRoleFilter('manufacturer')}
              className={`h-9 px-3 rounded-xl text-xs font-semibold tabular-nums transition-colors ${
                roleFilter === 'manufacturer'
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              مصنّعة ({index.totalsByRole.manufacturer})
            </button>
            {hasMarketing && (
              <button
                type="button"
                onClick={() => setRoleFilter('marketing')}
                className={`h-9 px-3 rounded-xl text-xs font-semibold tabular-nums transition-colors ${
                  roleFilter === 'marketing'
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                مسوّقة ({index.totalsByRole.marketing})
              </button>
            )}
            {hasDistributor && (
              <button
                type="button"
                onClick={() => setRoleFilter('distributor')}
                className={`h-9 px-3 rounded-xl text-xs font-semibold tabular-nums transition-colors ${
                  roleFilter === 'distributor'
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                موزّعة ({index.totalsByRole.distributor})
              </button>
            )}
          </div>
        )}

        {/* Interactive Similarity Review & Undo Panel (NEVER modifies Drug records) */}
        {reviewOpen && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
            {index.similarPairs.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  لم يتم دمج هذه الأسماء تلقائياً حمايةً لدقة بياناتك. عند قبول الدمج، تُجمع تحت بطاقة واحدة مع بقاء الاسم الأصلي داخل كل دواء دون تغيير، ويمكنك التراجع في أي وقت.
                </p>
                <div className="divide-y divide-slate-200/70 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-950/40 overflow-hidden">
                  {index.similarPairs.map((pair) => {
                    const primaryIsA = pair.countA >= pair.countB;
                    const primaryKey = primaryIsA ? pair.keyA : pair.keyB;
                    const mergedKey = primaryIsA ? pair.keyB : pair.keyA;
                    const primaryName = primaryIsA ? pair.nameA : pair.nameB;
                    const mergedName = primaryIsA ? pair.nameB : pair.nameA;
                    const countryHint =
                      pair.countryStatus === 'match'
                        ? 'تطابق الدولة'
                        : pair.countryStatus === 'conflict'
                          ? 'تنبيه: اختلاف الدولة'
                          : 'الدولة غير محددة';

                    return (
                      <div key={pair.id} className="p-3 sm:p-3.5 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                            <button
                              type="button"
                              onClick={() => onSelectCompanyKey(pair.keyA)}
                              className="font-bold text-sky-700 dark:text-sky-400 hover:underline truncate max-w-[200px]"
                              dir="auto"
                            >
                              {pair.nameA} ({pair.countA})
                            </button>
                            <span className="text-slate-400">↔</span>
                            <button
                              type="button"
                              onClick={() => onSelectCompanyKey(pair.keyB)}
                              className="font-bold text-sky-700 dark:text-sky-400 hover:underline truncate max-w-[200px]"
                              dir="auto"
                            >
                              {pair.nameB} ({pair.countB})
                            </button>
                          </div>
                          <span
                            className={`text-[11px] font-semibold ${
                              pair.countryStatus === 'conflict'
                                ? 'text-rose-600 dark:text-rose-400'
                                : pair.countryStatus === 'match'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {pair.reasonLabelAr} · {countryHint}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleAcceptMerge(primaryKey, mergedKey, primaryName, mergedName)}
                            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-colors"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>قبول الدمج تحت «{primaryName}»</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRejectPair(pair.id, pair.nameA, pair.nameB)}
                            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>رفض الدمج</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {totalSavedDecisions > 0 && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowDecisionHistory((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    سجل قراراتك السابقة والتراجع ({totalSavedDecisions})
                  </span>
                  {showDecisionHistory ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {showDecisionHistory && (
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden text-xs">
                    {decisions.merges.map((m) => (
                      <div key={m.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700 dark:text-slate-200 min-w-0 truncate" dir="auto">
                          تم دمج <strong>{m.mergedName}</strong> ← <strong>{m.primaryName}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleUndoMerge(m.id, m.mergedName)}
                          className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-bold hover:underline shrink-0"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                          تراجع
                        </button>
                      </div>
                    ))}
                    {decisions.rejectedPairIds.map((r) => (
                      <div key={r.pairId} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400 min-w-0 truncate" dir="auto">
                          مرفوض: {r.nameA} ↔ {r.nameB}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRestoreRejectedPair(r.pairId)}
                          className="text-sky-700 dark:text-sky-400 font-semibold hover:underline shrink-0"
                        >
                          إعادة للمراجعة
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2-Column Large Equal-Size Square Grid on Mobile (~4 visible per screen) */}
      {index.companies.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl py-14 px-6 text-center space-y-2">
          <Building2 className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <h2 className="text-base font-bold text-slate-800 dark:text-slate-200">
            لا توجد شركات دوائية مسجّلة حتى الآن
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            تظهر مربعات الشركات تلقائياً بمجرد إضافة الشركة المصنّعة أو المسوّقة في ملف أي دواء.
          </p>
        </div>
      ) : filteredCompanies.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl py-12 px-6 text-center space-y-2">
          <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
            لا توجد شركات مطابقة للبحث أو الفلتر المحدد
          </p>
          <button
            type="button"
            onClick={() => {
              setCompanyQuery('');
              setRoleFilter('all');
            }}
            className="inline-flex items-center h-9 px-4 rounded-xl text-xs font-semibold text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40"
          >
            إظهار جميع الشركات
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {visibleCompanies.map((company) => {
              const displayCount =
                roleFilter === 'all' ? company.drugCount : company.roleCounts[roleFilter];
              const countryLabel =
                company.countries.length > 0 ? company.countries[0] : 'دولة غير محددة';
              const nonPrimaryRole =
                roleFilter === 'all' && !company.roles.includes('manufacturer')
                  ? formatCompanyRoleAr(company.roles[0])
                  : '';

              return (
                <button
                  key={company.companyId}
                  type="button"
                  onClick={() => onSelectCompanyKey(company.key)}
                  className="w-full min-h-[184px] sm:min-h-[204px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500 dark:hover:border-sky-500 rounded-2xl p-4 sm:p-5 shadow-xs hover:shadow-sm transition-all flex flex-col items-center justify-between text-center min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 group"
                >
                  {/* Professional uniform pharma building icon */}
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200/70 dark:border-sky-800/70 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0 group-hover:scale-[1.04] transition-transform">
                    <Building2 className="w-6 h-6 sm:w-7 sm:h-7" />
                  </div>

                  {/* Unified Name + Country (strictly contained inside tile) */}
                  <div className="w-full min-w-0 space-y-1 my-2">
                    <h2
                      dir="auto"
                      className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-sky-700 dark:group-hover:text-sky-400 transition-colors leading-snug line-clamp-2 break-words"
                    >
                      {company.displayName}
                    </h2>
                    <p
                      dir="auto"
                      className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate max-w-full"
                    >
                      {countryLabel}
                      {nonPrimaryRole ? ` · ${nonPrimaryRole}` : ''}
                    </p>
                  </div>

                  {/* Prominent Drug Count */}
                  <div className="w-full pt-2 border-t border-slate-100 dark:border-slate-800 text-sm sm:text-base font-extrabold tabular-nums text-sky-700 dark:text-sky-400">
                    {formatArabicDrugCount(displayCount)}
                  </div>
                </button>
              );
            })}
          </div>

          {filteredCompanies.length > visibleCompaniesCount && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setVisibleCompaniesCount((c) => c + COMPANIES_PAGE_STEP)}
                className="h-11 px-6 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 tabular-nums transition-colors"
              >
                عرض المزيد ({filteredCompanies.length - visibleCompaniesCount} شركة متبقية)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const CompaniesView = React.memo(CompaniesViewInner);
