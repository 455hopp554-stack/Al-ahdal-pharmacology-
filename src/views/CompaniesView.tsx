import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Edit3,
  GitMerge,
  Globe,
  Link2,
  Plus,
  RotateCcw,
  Search,
  Undo2,
  Unlink,
  X,
} from 'lucide-react';
import type { Category, DrugBatch, DrugFull } from '../types/pharmacology';
import {
  buildCompaniesIndex,
  filterAndSortCompanies,
  filterAndSortCompanyDrugs,
  formatArabicDrugCount,
  getCompanyDrugCategoryLabel,
  type CompanyDrugSortMode,
  type CompanySortMode,
} from '../utils/companiesEngine';
import {
  addCompanyMergeRule,
  addRejectedCompanyPair,
  loadCompanyDecisions,
  removeCompanyMergeRule,
  removeRejectedCompanyPair,
  saveCompanyDecisions,
  upsertCompanyProfileOverride,
  type CompanyUserDecisions,
} from '../utils/companyDecisionsStorage';
import { BlobImage } from '../components/BlobImage';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';

interface CompaniesViewProps {
  drugs: DrugFull[];
  batches?: DrugBatch[];
  categories: Category[];
  scopeUid?: string | null;
  selectedCompanyKey: string | null;
  onSelectCompanyKey: (key: string | null) => void;
  onOpenDrug: (drugId: string) => void;
}

const COMPANIES_PAGE_STEP = 48;
const COMPANY_DRUGS_PAGE_STEP = 36;

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
function getTextDir(text: string): 'rtl' | 'ltr' {
  return ARABIC_SCRIPT_RE.test(text) ? 'rtl' : 'ltr';
}

interface CompanyDrugCardProps {
  drug: DrugFull;
  categoryLabel: string;
  showCountry: boolean;
  onOpenDrug: (drugId: string) => void;
}

const CompanyDrugCard: React.FC<CompanyDrugCardProps> = React.memo(
  ({ drug, categoryLabel, showCountry, onOpenDrug }) => {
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
    const countryLabel = (drug.countryOfOrigin || '').trim();
    const footerParts = [
      categoryLabel,
      showCountry && countryLabel ? `المنشأ: ${countryLabel}` : '',
      priceLabel,
    ].filter(Boolean);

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
                      part === priceLabel && priceLabel
                        ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                        : part.startsWith('المنشأ:')
                          ? 'font-medium text-amber-800 dark:text-amber-300'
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
  categories,
  scopeUid,
  selectedCompanyKey,
  onSelectCompanyKey,
  onOpenDrug,
}) => {
  // User-isolated identity/alias/merge decisions (NEVER mutates any Drug record)
  const { requestDelete } = useConfirmDelete();
  const [decisions, setDecisions] = useState<CompanyUserDecisions>(() =>
    loadCompanyDecisions(scopeUid)
  );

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
  const [visibleCompaniesCount, setVisibleCompaniesCount] = useState(COMPANIES_PAGE_STEP);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [showDecisionHistory, setShowDecisionHistory] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const [drugQuery, setDrugQuery] = useState('');
  const [drugSort, setDrugSort] = useState<CompanyDrugSortMode>('brand');
  const [visibleDrugsCount, setVisibleDrugsCount] = useState(COMPANY_DRUGS_PAGE_STEP);

  // Identity & Manual Alias editor state inside active company profile
  const [identityEditorOpen, setIdentityEditorOpen] = useState(false);
  const [editNameEn, setEditNameEn] = useState('');
  const [editNameAr, setEditNameAr] = useState('');
  const [newAliasInput, setNewAliasInput] = useState('');
  const [linkTargetKey, setLinkTargetKey] = useState('');

  const flashToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 3400);
  }, []);

  const index = useMemo(
    () => buildCompaniesIndex(drugs, { decisions }),
    [drugs, decisions]
  );

  // Preserve lightweight historical record so deleting a company's last drug
  // never silently erases its bilingual identity or alias metadata.
  useEffect(() => {
    if (index.companies.length === 0) return;
    let changed = false;
    const nextHistory = { ...decisions.history };
    const nowIso = new Date().toISOString();
    for (const c of index.companies) {
      const prev = nextHistory[c.key];
      const sameName =
        prev &&
        prev.displayName === c.displayName &&
        (prev.nameEn || '') === c.nameEn &&
        (prev.nameAr || '') === c.nameAr;
      const sameAliases = prev && prev.aliases.length === c.aliases.length;
      if (!prev || !sameName || !sameAliases) {
        nextHistory[c.key] = {
          companyId: c.companyId,
          key: c.key,
          displayName: c.displayName,
          nameEn: c.nameEn,
          nameAr: c.nameAr,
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
    setVisibleDrugsCount(COMPANY_DRUGS_PAGE_STEP);
    setIdentityEditorOpen(false);
    setNewAliasInput('');
    setLinkTargetKey('');
  }, [selectedCompanyKey]);

  useEffect(() => {
    if (identityEditorOpen && activeCompany) {
      const ov = decisions.profileOverrides[activeCompany.key];
      setEditNameEn(ov?.nameEn ?? activeCompany.nameEn ?? '');
      setEditNameAr(ov?.nameAr ?? activeCompany.nameAr ?? '');
    }
  }, [identityEditorOpen, activeCompany, decisions.profileOverrides]);

  useEffect(() => {
    setVisibleCompaniesCount(COMPANIES_PAGE_STEP);
  }, [companyQuery, companySort]);

  useEffect(() => {
    setVisibleDrugsCount(COMPANY_DRUGS_PAGE_STEP);
  }, [drugQuery, drugSort]);

  const filteredCompanies = useMemo(
    () => filterAndSortCompanies(index.companies, companyQuery, companySort),
    [index.companies, companyQuery, companySort]
  );

  const visibleCompanies = useMemo(
    () => filteredCompanies.slice(0, visibleCompaniesCount),
    [filteredCompanies, visibleCompaniesCount]
  );

  const activeCompanyDrugs = useMemo(
    () =>
      activeCompany
        ? filterAndSortCompanyDrugs(activeCompany.drugs, categories, drugQuery, drugSort)
        : [],
    [activeCompany, categories, drugQuery, drugSort]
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

  const otherCompaniesForLinking = useMemo(() => {
    if (!activeCompany) return [];
    return index.companies.filter((c) => c.key !== activeCompany.key);
  }, [index.companies, activeCompany]);

  const handleAcceptMerge = (
    primaryKey: string,
    mergedKey: string,
    primaryName: string,
    mergedName: string
  ) => {
    const next = addCompanyMergeRule(decisions, {
      primaryKey,
      mergedKey,
      primaryName,
      mergedName,
    });
    commitDecisions(next);
    flashToast(`تم توحيد «${mergedName}» تحت «${primaryName}» دون تعديل ملفات الأدوية.`);
  };

  const handleRejectPair = (pairId: string, nameA: string, nameB: string) => {
    const next = addRejectedCompanyPair(decisions, { pairId, nameA, nameB });
    commitDecisions(next);
    flashToast(`تم فصل «${nameA}» عن «${nameB}» كشركتين مستقلتين.`);
  };

  const handleUndoMerge = (ruleId: string, mergedName: string) => {
    void requestDelete({
      itemName: mergedName,
      itemType: 'قاعدة دمج شركة دوائية',
      impactNote: 'ستُفصل الشركة وتعود كأيقونة مستقلة دون تعديل أو حذف أي ملف دواء.',
      recoverable: false,
      successMessage: `تم التراجع عن دمج «${mergedName}» بنجاح`,
      onConfirm: () => {
        const next = removeCompanyMergeRule(decisions, ruleId);
        commitDecisions(next);
      },
    });
  };

  const handleRestoreRejectedPair = (pairId: string) => {
    const next = removeRejectedCompanyPair(decisions, pairId);
    commitDecisions(next);
    flashToast('تمت إعادة ربط الزوج للمراجعة أو التوحيد التلقائي.');
  };

  const handleSaveIdentityNames = () => {
    if (!activeCompany) return;
    const next = upsertCompanyProfileOverride(decisions, activeCompany.key, {
      nameEn: editNameEn,
      nameAr: editNameAr,
    });
    commitDecisions(next);
    flashToast('تم حفظ هوية الشركة بالعربية والإنجليزية دون تغيير ملفات الأدوية.');
  };

  const handleAddCustomAlias = () => {
    if (!activeCompany) return;
    const trimmed = newAliasInput.trim();
    if (!trimmed) return;
    const existing = decisions.profileOverrides[activeCompany.key]?.customAliases || [];
    const next = upsertCompanyProfileOverride(decisions, activeCompany.key, {
      customAliases: [...existing, trimmed],
    });
    commitDecisions(next);
    setNewAliasInput('');
    flashToast(`تمت إضافة الاسم البديل «${trimmed}» إلى هوية الشركة.`);
  };

  const handleRemoveCustomAlias = (aliasToRemove: string) => {
    if (!activeCompany) return;
    void requestDelete({
      itemName: aliasToRemove,
      itemType: 'اسم بديل مخصص لشركة أدوية',
      impactNote: `مرتبط بهوية «${activeCompany.displayName}». لن يتأثر النص الأصلي المسجل داخل ملفات الأدوية.`,
      recoverable: false,
      onConfirm: () => {
        const existing = decisions.profileOverrides[activeCompany.key]?.customAliases || [];
        const next = upsertCompanyProfileOverride(decisions, activeCompany.key, {
          customAliases: existing.filter((a) => a !== aliasToRemove),
        });
        commitDecisions(next);
      },
    });
  };

  const handleManualLinkCompany = () => {
    if (!activeCompany || !linkTargetKey) return;
    const target = index.companyMap.get(linkTargetKey);
    if (!target) return;
    handleAcceptMerge(activeCompany.key, target.key, activeCompany.displayName, target.displayName);
    setLinkTargetKey('');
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
    const hasBothScripts =
      Boolean(activeCompany.nameEn) &&
      Boolean(activeCompany.nameAr) &&
      activeCompany.nameEn.toLowerCase() !== activeCompany.nameAr.toLowerCase();
    const primaryTitle = activeCompany.nameEn || activeCompany.nameAr || activeCompany.displayName;
    const secondaryTitle = hasBothScripts ? activeCompany.nameAr : '';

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
          {/* Top action bar — separated from the title so buttons never squeeze the company name */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onSelectCompanyKey(null)}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 sm:px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowRight className="w-4 h-4 shrink-0" />
              <span>رجوع للشركات</span>
            </button>

            <button
              type="button"
              onClick={() => setIdentityEditorOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/35 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 transition-colors whitespace-nowrap shrink-0"
            >
              <Edit3 className="w-3.5 h-3.5 shrink-0" />
              <span>تعديل الهوية والأسماء</span>
            </button>
          </div>

          {/* Dedicated full-width Company Title Banner */}
          <div className="w-full min-w-0 rounded-2xl bg-gradient-to-l from-sky-50/80 via-slate-50/70 to-white dark:from-sky-950/35 dark:via-slate-800/45 dark:to-slate-900 border border-sky-200/70 dark:border-sky-800/50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-4">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white dark:bg-slate-900 border border-sky-200/80 dark:border-sky-800/70 text-sky-700 dark:text-sky-400 shadow-xs flex items-center justify-center shrink-0">
              <Building2 className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>

            <div className="w-full min-w-0 flex-1 space-y-1.5">
              <h1
                dir={getTextDir(primaryTitle)}
                className="w-full max-w-full text-xl sm:text-2xl lg:text-[26px] font-extrabold text-slate-900 dark:text-white leading-snug tracking-normal whitespace-normal break-normal [word-break:normal] [overflow-wrap:break-word] [unicode-bidi:isolate] text-right"
              >
                {primaryTitle}
              </h1>

              {secondaryTitle && (
                <p
                  dir={getTextDir(secondaryTitle)}
                  className="w-full max-w-full text-sm sm:text-base font-semibold text-slate-600 dark:text-slate-300 leading-relaxed whitespace-normal break-normal [word-break:normal] [overflow-wrap:break-word] [unicode-bidi:isolate] text-right"
                >
                  {secondaryTitle}
                </p>
              )}
            </div>
          </div>

          {/* Company metadata row — full width below the title */}
          <div className="w-full min-w-0 space-y-2">
            <div className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-bold text-sky-700 dark:text-sky-400">
                {formatArabicDrugCount(activeCompany.drugCount)}
              </span>
              {activeCompany.categoryCount > 0 && (
                <>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                  <span>
                    {activeCompany.categoryCount === 1
                      ? 'تصنيف دوائي واحد'
                      : activeCompany.categoryCount === 2
                        ? 'تصنيفان دوائيان'
                        : `${activeCompany.categoryCount} تصنيفات دوائية`}
                  </span>
                </>
              )}
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
              <span>شركة مصنّعة</span>
            </div>

            {/* Country of Origin block (exact stored data, never guessed) */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
              <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-semibold text-slate-700 dark:text-slate-200">بلد المنشأ:</span>
              {activeCompany.countryCounts.length === 0 ? (
                <span className="text-slate-500 dark:text-slate-400">غير محدد في ملفات الأدوية</span>
              ) : (
                <span className="tabular-nums whitespace-normal break-normal [word-break:normal] [overflow-wrap:break-word]">
                  {activeCompany.countryCounts
                    .map((cc) =>
                      activeCompany.hasMultipleCountries
                        ? `${cc.country} (${cc.count})`
                        : cc.country
                    )
                    .join(' · ')}
                </span>
              )}
            </div>

            {activeCompany.aliases.length > 0 && (
              <p
                className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed whitespace-normal break-normal [word-break:normal] [overflow-wrap:break-word]"
                dir="auto"
              >
                الأسماء المرتبطة: {activeCompany.aliases.join(' · ')}
              </p>
            )}
          </div>

          {/* Multiple countries verification notice (read-only, never overwrites drug records) */}
          {activeCompany.hasMultipleCountries && (
            <div
              role="note"
              className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/75 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-100 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong>تنبيه للتحقق:</strong> بعض أدوية هذه الشركة مسجلة ببلدان منشأ مختلفة. يعرض التطبيق البلد المسجل داخل كل دواء كما هو دون استبدال أو افتراض.
              </p>
            </div>
          )}

          {/* Interactive Identity & Manual Alias Mapping Panel (isolated per UID, never modifies drugs) */}
          {identityEditorOpen && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200">
                    الاسم الإنجليزي للشركة
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={editNameEn}
                    onChange={(e) => setEditNameEn(e.target.value)}
                    placeholder="Boehringer Ingelheim"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200">
                    الاسم العربي للشركة
                  </label>
                  <input
                    type="text"
                    dir="rtl"
                    value={editNameAr}
                    onChange={(e) => setEditNameAr(e.target.value)}
                    placeholder="بورينجر إنجلهايم"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveIdentityNames}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>حفظ الاسم الموحد</span>
                </button>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  يُحفظ كإعداد عرض موحّد لحسابك ولا يغيّر النص الأصلي المسجل داخل ملف الدواء.
                </span>
              </div>

              {/* Manual custom alias addition */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="font-bold text-slate-800 dark:text-slate-100">
                  ربط الأسماء البديلة يدوياً (عربي أو إنجليزي)
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newAliasInput}
                    onChange={(e) => setNewAliasInput(e.target.value)}
                    placeholder="أضف اسماً بديلاً مثل: بويرنجر أو Boehringer Pharma"
                    className="flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <button
                    type="button"
                    disabled={!newAliasInput.trim()}
                    onClick={handleAddCustomAlias}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-700 disabled:opacity-50 text-white font-bold shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة اسم بديل</span>
                  </button>
                </div>

                {activeCompany.customAliases.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {activeCompany.customAliases.map((alias) => (
                      <span
                        key={alias}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                      >
                        <span dir="auto">{alias}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomAlias(alias)}
                          className="text-slate-400 hover:text-rose-600"
                          aria-label={`حذف ${alias}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Manual link to another existing company */}
              {otherCompaniesForLinking.length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                    <span>دمج شركة أخرى موجودة تحت هذه الهوية</span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={linkTargetKey}
                      onChange={(e) => setLinkTargetKey(e.target.value)}
                      className="flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="">اختر شركة لضمها إلى «{activeCompany.displayName}»...</option>
                      {otherCompaniesForLinking.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.nameEn && c.nameAr && c.nameEn !== c.nameAr
                            ? `${c.nameEn} — ${c.nameAr} (${c.drugCount})`
                            : `${c.displayName} (${c.drugCount})`}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!linkTargetKey}
                      onClick={handleManualLinkCompany}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold shrink-0"
                    >
                      <GitMerge className="w-3.5 h-3.5" />
                      <span>ربط تحت هذه الشركة</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Auto-unified bilingual/spelling pairs (allow pharmacist to unlink anytime) */}
              {activeCompany.autoUnifiedPairs.length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="font-bold text-slate-800 dark:text-slate-100">
                    التوحيد التلقائي النشط للأسماء المتطابقة
                  </div>
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-950/40 overflow-hidden">
                    {activeCompany.autoUnifiedPairs.map((pair) => (
                      <div
                        key={pair.pairId}
                        className="px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                      >
                        <span className="text-slate-700 dark:text-slate-200" dir="auto">
                          <strong>{pair.nameA}</strong> ↔ <strong>{pair.nameB}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRejectPair(pair.pairId, pair.nameA, pair.nameB)}
                          className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-semibold hover:underline shrink-0"
                        >
                          <Unlink className="w-3.5 h-3.5" />
                          <span>فصل كشركتين</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Undo Merge Strip if user previously merged into this company */}
          {companyMergeRules.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">عمليات دمج يدوية معتمدة:</span>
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

          {/* Search & Sort inside Company */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={drugQuery}
                onChange={(e) => setDrugQuery(e.target.value)}
                placeholder="ابحث داخل أدوية هذه الشركة (الاسم، التركيز، التصنيف، بلد المنشأ)..."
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
              onClick={() => setDrugQuery('')}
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
                  showCountry={activeCompany.hasMultipleCountries}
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
  // COMPANIES DIRECTORY — 2-COLUMN LARGE SQUARE TILE GRID (MANUFACTURERS ONLY)
  // ---------------------------------------------------------------------------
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
                <span>{index.companies.length} شركة مصنّعة</span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                <span>{formatArabicDrugCount(index.totalLinkedDrugs)}</span>
                {index.unassignedDrugCount > 0 && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span>{index.unassignedDrugCount} بدون شركة مصنّعة</span>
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
                  : `سجل التوحيد (${totalSavedDecisions})`}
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
              placeholder="ابحث بالاسم العربي أو الإنجليزي، الاسم البديل، أو بلد المنشأ..."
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
            <option value="country">ترتيب: بلد المنشأ</option>
          </select>
        </div>

        {/* Interactive Similarity Review & Undo Panel (NEVER modifies Drug records) */}
        {reviewOpen && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
            {index.similarPairs.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  لم يتم دمج هذه الأسماء تلقائياً حمايةً لدقة بياناتك. عند قبول التوحيد تُجمع تحت أيقونة واحدة مع بقاء الاسم الأصلي داخل كل دواء دون تغيير، ويمكنك التراجع في أي وقت.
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
                        ? 'تطابق البلد'
                        : pair.countryStatus === 'conflict'
                          ? 'تنبيه: اختلاف البلد'
                          : 'البلد غير محدد';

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
                            <span>توحيد تحت «{primaryName}»</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRejectPair(pair.id, pair.nameA, pair.nameB)}
                            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>إبقاؤهما منفصلتين</span>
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
                  <span>سجل قرارات التوحيد والفصل ({totalSavedDecisions})</span>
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
                          تم توحيد <strong>{m.mergedName}</strong> ← <strong>{m.primaryName}</strong>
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
                          منفصلتان: {r.nameA} ↔ {r.nameB}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRestoreRejectedPair(r.pairId)}
                          className="text-sky-700 dark:text-sky-400 font-semibold hover:underline shrink-0"
                        >
                          إلغاء الفصل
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

      {/* 2-Column Large Equal-Size Square Grid on Mobile */}
      {index.companies.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl py-14 px-6 text-center space-y-2">
          <Building2 className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <h2 className="text-base font-bold text-slate-800 dark:text-slate-200">
            لا توجد شركات مصنّعة مسجّلة حتى الآن
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            تظهر أيقونات الشركات تلقائياً بمجرد تسجيل الشركة المصنّعة داخل ملف أي دواء. الشركات المسوّقة والمغلّفة تظهر داخل ملف الدواء فقط.
          </p>
        </div>
      ) : filteredCompanies.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl py-12 px-6 text-center space-y-2">
          <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
            لا توجد شركات مطابقة للبحث المحدد
          </p>
          <button
            type="button"
            onClick={() => setCompanyQuery('')}
            className="inline-flex items-center h-9 px-4 rounded-xl text-xs font-semibold text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40"
          >
            إظهار جميع الشركات
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {visibleCompanies.map((company) => {
              const hasBoth =
                Boolean(company.nameEn) &&
                Boolean(company.nameAr) &&
                company.nameEn.toLowerCase() !== company.nameAr.toLowerCase();
              const primaryLabel = company.nameEn || company.nameAr || company.displayName;
              const secondaryLabel = hasBoth ? company.nameAr : '';
              const countryLabel = company.hasMultipleCountries
                ? `بلدان متعددة (${company.countries.length})`
                : company.countries[0] || 'بلد غير محدد';

              return (
                <button
                  key={company.companyId}
                  type="button"
                  onClick={() => onSelectCompanyKey(company.key)}
                  className="w-full min-h-[196px] sm:min-h-[214px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500 dark:hover:border-sky-500 rounded-2xl p-3.5 sm:p-5 shadow-xs hover:shadow-sm transition-all flex flex-col items-center justify-between text-center min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 group"
                >
                  {/* Professional uniform pharma building icon */}
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200/70 dark:border-sky-800/70 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0 group-hover:scale-[1.04] transition-transform">
                    <Building2 className="w-6 h-6 sm:w-7 sm:h-7" />
                  </div>

                  {/* Bilingual Unified Name + Country of Origin */}
                  <div className="w-full min-w-0 space-y-1 my-2">
                    <h2
                      dir={getTextDir(primaryLabel)}
                      className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-sky-700 dark:group-hover:text-sky-400 transition-colors leading-snug line-clamp-2 whitespace-normal break-normal [word-break:normal] [overflow-wrap:break-word] [unicode-bidi:isolate]"
                    >
                      {primaryLabel}
                    </h2>
                    {secondaryLabel && (
                      <p
                        dir={getTextDir(secondaryLabel)}
                        className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 truncate max-w-full [unicode-bidi:isolate]"
                      >
                        {secondaryLabel}
                      </p>
                    )}
                    <p
                      dir="auto"
                      className={`text-[11px] truncate max-w-full tabular-nums ${
                        company.hasMultipleCountries
                          ? 'font-semibold text-amber-700 dark:text-amber-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {countryLabel}
                    </p>
                  </div>

                  {/* Prominent Drug Count */}
                  <div className="w-full pt-2 border-t border-slate-100 dark:border-slate-800 text-sm sm:text-base font-extrabold tabular-nums text-sky-700 dark:text-sky-400">
                    {formatArabicDrugCount(company.drugCount)}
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
