import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FilePlus2,
  Globe,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { DrugFull, MedicalReference, ReferenceSourceType } from '../types/pharmacology';
import {
  deleteMedicalReference,
  saveMedicalReference,
  toggleReferenceVerified,
} from '../db/database';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';
import { fetchOpenFdaLabels, type OpenFdaLabelSnippet } from '../utils/openFdaLookup';
import { RichTextEditor } from '../components/RichTextEditor';
import { FormattedText } from '../components/FormattedText';
import { hasRichTextContent, stripRichTextFormatting } from '../utils/richText';

interface ReferencesViewProps {
  drugs: DrugFull[];
  references: MedicalReference[];
  initialDrugId?: string | null;
  onOpenDrug: (drugId: string) => void;
  onCreateDrugFromLeaflet?: (leaflet: OpenFdaLabelSnippet) => void;
  onDataChanged: () => Promise<void>;
}

const LEAFLET_SECTION_LABELS: Record<string, string> = {
  boxedWarning: 'تحذير الصندوق الأسود (Boxed Warning)',
  indications: 'دواعي الاستعمال (Indications)',
  dosage: 'الجرعة وطريقة الاستخدام (Dosage & Administration)',
  contraindications: 'موانع الاستخدام (Contraindications)',
  warnings: 'التحذيرات والاحتياطات (Warnings & Precautions)',
  adverseReactions: 'الآثار الجانبية (Adverse Reactions)',
  interactions: 'التداخلات الدوائية (Drug Interactions)',
  pharmacology: 'آلية العمل والحركية (Clinical Pharmacology)',
  pharmacokinetics: 'الحرائك الدوائية (Pharmacokinetics)',
  specialPopulations: 'الفئات الخاصة والحمل والرضاعة (Use in Specific Populations)',
  overdosage: 'الجرعة الزائدة والتدبير (Overdosage)',
};

const SOURCE_TYPES: Array<{ value: ReferenceSourceType; label: string }> = [
  { value: 'FDA', label: 'FDA (إدارة الغذاء والدواء)' },
  { value: 'DailyMed', label: 'DailyMed (NIH)' },
  { value: 'EMA', label: 'EMA (الوكالة الأوروبية للدواء)' },
  { value: 'NHS', label: 'NHS (هيئة الصحة البريطانية)' },
  { value: 'MedlinePlus', label: 'MedlinePlus (NLM)' },
  { value: 'Book', label: 'مرجع / كتاب صيدلاني' },
  { value: 'Guideline', label: 'دليل إرشادي (Guideline)' },
  { value: 'Other', label: 'مصدر علمي آخر' },
];

const TRUSTED_PORTALS = [
  { name: 'U.S. FDA Labels', url: 'https://labels.fda.gov/' },
  { name: 'DailyMed (NIH)', url: 'https://dailymed.nlm.nih.gov/dailymed/' },
  { name: 'EMA Medicines', url: 'https://www.ema.europa.eu/en/medicines' },
  { name: 'NHS Medicines', url: 'https://www.nhs.uk/medicines/' },
  { name: 'MedlinePlus Drugs', url: 'https://medlineplus.gov/druginformation.html' },
];

export const ReferencesView: React.FC<ReferencesViewProps> = ({
  drugs,
  references,
  initialDrugId,
  onOpenDrug,
  onCreateDrugFromLeaflet,
  onDataChanged,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [drugId, setDrugId] = useState<string>(initialDrugId || '');
  const [sourceName, setSourceName] = useState('');
  const [sourceType, setSourceType] = useState<ReferenceSourceType>('FDA');
  const [publicationTitle, setPublicationTitle] = useState('');
  const [url, setUrl] = useState('');
  const [authorOrPublisher, setAuthorOrPublisher] = useState('');
  const [publishedDate, setPublishedDate] = useState('');
  const [lastReviewedDate, setLastReviewedDate] = useState('');
  const [supportedSection, setSupportedSection] = useState('');
  const [pharmacistNotes, setPharmacistNotes] = useState('');
  const [verifiedByPharmacist, setVerifiedByPharmacist] = useState(true);
  const [saving, setSaving] = useState(false);

  const { requestDelete } = useConfirmDelete();
  const [search, setSearch] = useState('');
  const [filterDrugId, setFilterDrugId] = useState<string>(initialDrugId || 'all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'verified' | 'unverified'>('all');

  // Optional live OpenFDA search
  const [fdaQuery, setFdaQuery] = useState('');
  const [fdaLoading, setFdaLoading] = useState(false);
  const [fdaError, setFdaError] = useState('');
  const [fdaHits, setFdaHits] = useState<OpenFdaLabelSnippet[]>([]);
  const [leafletLangMap, setLeafletLangMap] = useState<Record<string, 'ar' | 'en'>>({});
  const [expandedLeafletKey, setExpandedLeafletKey] = useState<string | null>(null);

  const drugMap = useMemo(() => new Map(drugs.map((d) => [d.id, d])), [drugs]);

  const resetForm = () => {
    setEditingId(null);
    setSourceName('');
    setSourceType('FDA');
    setPublicationTitle('');
    setUrl('');
    setAuthorOrPublisher('');
    setPublishedDate('');
    setLastReviewedDate('');
    setSupportedSection('');
    setPharmacistNotes('');
    setVerifiedByPharmacist(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceName.trim() && !publicationTitle.trim()) return;
    setSaving(true);
    try {
      await saveMedicalReference({
        id: editingId || undefined,
        drugId: drugId || null,
        sourceName: sourceName.trim() || sourceType,
        sourceType,
        publicationTitle,
        url,
        authorOrPublisher,
        publishedDate,
        lastReviewedDate,
        supportedSection,
        pharmacistNotes,
        verifiedByPharmacist,
      });
      resetForm();
      await onDataChanged();
    } finally {
      setSaving(false);
    }
  };

  const handleFdaLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = fdaQuery.trim();
    if (!cleaned) return;
    setFdaLoading(true);
    setFdaError('');
    setFdaHits([]);
    setExpandedLeafletKey(null);
    try {
      const numericBarcode = /^\d{8,14}$/.test(cleaned) ? cleaned : undefined;
      const hits = await fetchOpenFdaLabels(numericBarcode ? '' : cleaned, 3, {
        barcode: numericBarcode,
        translateToArabic: true,
      });
      if (hits.length === 0) {
        setFdaError('لم يتم العثور على نشرة FDA مطابقة لهذا الاسم أو الباركود.');
      } else {
        setFdaHits(hits);
        const firstKey = `${hits[0].setId || 'hit'}-0`;
        setExpandedLeafletKey(firstKey);
      }
    } catch (err) {
      setFdaError(err instanceof Error ? err.message : 'تعذر البحث في FDA');
    } finally {
      setFdaLoading(false);
    }
  };

  const handleImportFdaAsUnverified = async (hit: OpenFdaLabelSnippet) => {
    const arSummary = hit.arabicSections?.indications || hit.indicationsText;
    await saveMedicalReference({
      drugId: drugId || null,
      sourceName: 'DailyMed / U.S. FDA Label',
      sourceType: 'DailyMed',
      publicationTitle: `${hit.brandName || hit.genericName} (${hit.genericName}) — Official Prescribing Information`,
      url: hit.fdaUrl,
      authorOrPublisher: hit.manufacturer || 'U.S. FDA',
      publishedDate: hit.effectiveDate,
      lastReviewedDate: '',
      supportedSection: 'معلومات الدواء / الجرعة / التداخلات / التحذيرات',
      pharmacistNotes: arSummary
        ? `ملخص مستورد من النشرة: ${arSummary.slice(0, 420)}...`
        : 'مرجع مستورد من OpenFDA بانتظار المراجعة الصيدلانية.',
      verifiedByPharmacist: false, // Strictly unverified until pharmacist reviews!
    });
    await onDataChanged();
  };

  const filteredReferences = useMemo(() => {
    const q = search.trim().toLowerCase();
    return references.filter((r) => {
      if (filterDrugId !== 'all' && r.drugId !== filterDrugId) return false;
      if (filterStatus === 'verified' && !r.verifiedByPharmacist) return false;
      if (filterStatus === 'unverified' && r.verifiedByPharmacist) return false;
      if (!q) return true;
      const d = r.drugId ? drugMap.get(r.drugId) : null;
      return `${r.sourceName} ${r.sourceType} ${r.publicationTitle} ${r.authorOrPublisher} ${r.supportedSection} ${stripRichTextFormatting(r.pharmacistNotes)} ${d?.brandName || ''} ${d?.genericName || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [references, filterDrugId, filterStatus, search, drugMap]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          المراجع الطبية والتوثيق العلمي (Medical References)
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          اربط الأدوية بمصادرها الطبية الرسمية (FDA, DailyMed, EMA, NHS, MedlinePlus أو الكتب المعتمدة) مع توثيق تاريخ المراجعة وحالة التحقق
        </p>
      </div>

      {/* Trusted Medical Portals & Optional OpenFDA Importer */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              بوابات طبية معتمدة والبحث الاختياري في نشرات FDA
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {TRUSTED_PORTALS.map((p) => (
              <a
                key={p.name}
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/30"
              >
                <span>{p.name}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            ))}
          </div>
        </div>

        <form onSubmit={handleFdaLookup} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            dir="ltr"
            value={fdaQuery}
            onChange={(e) => setFdaQuery(e.target.value)}
            placeholder="ابحث في نشرات FDA الرسمية باسم الدواء العلمي أو التجاري أو رقم الباركود (e.g. Amoxicillin)..."
            className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
          />
          <button
            type="submit"
            disabled={fdaLoading || !fdaQuery.trim()}
            className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50 shrink-0"
          >
            {fdaLoading ? 'جاري جلب النشرة والترجمة...' : 'جلب نشرة FDA (عربي / إنجليزي)'}
          </button>
        </form>

        {fdaError && (
          <div className="text-xs text-rose-600 dark:text-rose-400">{fdaError}</div>
        )}

        {fdaHits.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
              تنبيه: أي مرجع يُستورد من البحث الخارجي يُحفظ بحالة «بانتظار مراجعة الصيدلي» ولا يُعتمد تلقائياً قبل مراجعتك.
            </div>
            <div className="space-y-3">
              {fdaHits.map((hit, idx) => {
                const hitKey = `${hit.setId || 'hit'}-${idx}`;
                const hasArabic =
                  Boolean(hit.arabicSections) && Object.keys(hit.arabicSections || {}).length > 0;
                const activeLang = leafletLangMap[hitKey] || (hasArabic ? 'ar' : 'en');
                const sectionsToShow =
                  activeLang === 'ar' && hasArabic
                    ? hit.arabicSections || {}
                    : hit.englishSections || {};
                const isExpanded = expandedLeafletKey === hitKey;

                return (
                  <div
                    key={hitKey}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="font-bold text-sm text-slate-900 dark:text-white" dir="ltr">
                          {hit.brandName || hit.genericName} ({hit.genericName})
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                          <span>{hit.manufacturer}</span>
                          {hit.effectiveDate && <span className="font-mono">· {hit.effectiveDate}</span>}
                          {hit.dosageForm && <span>· {hit.dosageForm}</span>}
                          {hit.route && <span>· {hit.route}</span>}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {hasArabic && (
                          <div className="inline-flex rounded-lg border border-sky-200 dark:border-sky-800 bg-white dark:bg-slate-900 p-0.5 text-[11px] font-semibold">
                            <button
                              type="button"
                              onClick={() =>
                                setLeafletLangMap((prev) => ({ ...prev, [hitKey]: 'ar' }))
                              }
                              className={`px-2 py-0.5 rounded-md ${
                                activeLang === 'ar'
                                  ? 'bg-sky-600 text-white'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              العربية (مترجم)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setLeafletLangMap((prev) => ({ ...prev, [hitKey]: 'en' }))
                              }
                              className={`px-2 py-0.5 rounded-md ${
                                activeLang === 'en'
                                  ? 'bg-sky-600 text-white'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              English (FDA)
                            </button>
                          </div>
                        )}
                        <a
                          href={hit.fdaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/30"
                        >
                          <span>DailyMed / FDA</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedLeafletKey(isExpanded ? null : hitKey)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        {isExpanded ? 'طي أقسام النشرة' : 'عرض النشرة الدوائية الكاملة'}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleImportFdaAsUnverified(hit)}
                        className="px-3 py-1.5 rounded-lg border border-sky-600/40 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-[11px] font-semibold"
                      >
                        استيراد كمرجع غير مؤكد ({drugId ? 'للدواء المحدد' : 'مرجع عام'})
                      </button>

                      {onCreateDrugFromLeaflet && (
                        <button
                          type="button"
                          onClick={() => onCreateDrugFromLeaflet(hit)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                        >
                          <FilePlus2 className="w-3.5 h-3.5" />
                          <span>نقل البيانات لإنشاء ملف دواء</span>
                        </button>
                      )}
                    </div>

                    {isExpanded && (
                      <div
                        className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800"
                        dir={activeLang === 'en' ? 'ltr' : 'rtl'}
                      >
                        {Object.entries(sectionsToShow)
                          .filter(([, val]) => typeof val === 'string' && val.trim().length > 0)
                          .map(([secKey, secVal]) => (
                            <div
                              key={secKey}
                              className={`p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1 ${
                                activeLang === 'en' ? 'text-left' : 'text-right'
                              }`}
                            >
                              <div className="text-[11px] font-bold text-sky-700 dark:text-sky-400">
                                {LEAFLET_SECTION_LABELS[secKey] || secKey}
                              </div>
                              <div className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line max-h-48 overflow-y-auto">
                                {secVal}
                              </div>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Reference Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {editingId ? 'تعديل المرجع الطبي' : 'إضافة مرجع طبي موثوق'}
          </h2>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              الدواء المرتبط (اختياري)
            </label>
            <select
              value={drugId}
              onChange={(e) => setDrugId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">مرجع علمي عام (غير مرتبط بدواء محدد)</option>
              {drugs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.brandName || d.genericName}
                  {d.strength ? ` (${d.strength})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                نوع المصدر
              </label>
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as ReferenceSourceType)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                {SOURCE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                اسم المصدر *
              </label>
              <input
                type="text"
                required
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                placeholder="مثال: BNF 86 / FDA Label"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              عنوان النشرة أو الفصل العلمي
            </label>
            <input
              type="text"
              value={publicationTitle}
              onChange={(e) => setPublicationTitle(e.target.value)}
              placeholder="عنوان النشرة الدوائية أو المقالة أو الدليل الإرشادي"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              الرابط المباشر (URL)
            </label>
            <input
              type="url"
              dir="ltr"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                الجهة الناشرة / المؤلف
              </label>
              <input
                type="text"
                value={authorOrPublisher}
                onChange={(e) => setAuthorOrPublisher(e.target.value)}
                placeholder="مثال: U.S. FDA / NICE"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                المعلومة المدعومة
              </label>
              <input
                type="text"
                value={supportedSection}
                onChange={(e) => setSupportedSection(e.target.value)}
                placeholder="الجرعة / الحمل / التداخلات..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                تاريخ النشر / التحديث الرسمي
              </label>
              <input
                type="date"
                value={publishedDate}
                onChange={(e) => setPublishedDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                تاريخ مراجعة الصيدلي
              </label>
              <input
                type="date"
                value={lastReviewedDate}
                onChange={(e) => setLastReviewedDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              ملاحظات الصيدلي حول المرجع
            </label>
            <RichTextEditor
              rows={2}
              compact
              toolbarMode="docked"
              value={pharmacistNotes}
              onChange={setPharmacistNotes}
              placeholder="ملاحظات سريرية أو تلخيص النقطة المرجعية..."
              ariaLabel="ملاحظات الصيدلي حول المرجع"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={verifiedByPharmacist}
              onChange={(e) => setVerifiedByPharmacist(e.target.checked)}
              className="accent-emerald-600"
            />
            <span>تم التحقق من المرجع واعتماده من قِبل الصيدلي</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-1">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs"
              >
                إلغاء
              </button>
            )}
            <button
              type="submit"
              disabled={saving || (!sourceName.trim() && !publicationTitle.trim())}
              className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ...' : editingId ? 'تحديث المرجع' : 'حفظ المرجع'}</span>
            </button>
          </div>
        </form>

        {/* References List */}
        <div className="lg:col-span-7 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث في المراجع..."
                className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
            <select
              value={filterDrugId}
              onChange={(e) => setFilterDrugId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
            >
              <option value="all">جميع الأدوية والمراجع</option>
              {drugs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.brandName || d.genericName}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as 'all' | 'verified' | 'unverified')}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
            >
              <option value="all">كل حالات التحقق</option>
              <option value="verified">معتمد من الصيدلي</option>
              <option value="unverified">بانتظار التحقق</option>
            </select>
          </div>

          {filteredReferences.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                لا توجد مراجع طبية مسجلة
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                أضف مراجعك العلمية المعتمدة أو استورد مرجعاً من OpenFDA وقم بمراجعته.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredReferences.map((ref) => {
                const linkedDrug = ref.drugId ? drugMap.get(ref.drugId) : null;
                return (
                  <article
                    key={ref.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold">
                            {ref.sourceType}
                          </span>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            {ref.sourceName}
                          </h3>
                          <button
                            type="button"
                            onClick={async () => {
                              await toggleReferenceVerified(ref.id);
                              await onDataChanged();
                            }}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${
                              ref.verifiedByPharmacist
                                ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                            }`}
                          >
                            {ref.verifiedByPharmacist ? (
                              <>
                                <CheckCircle2 className="w-3 h-3" />
                                <span>معتمد من الصيدلي</span>
                              </>
                            ) : (
                              <>
                                <Clock className="w-3 h-3" />
                                <span>بانتظار التحقق (اضغط للاعتماد)</span>
                              </>
                            )}
                          </button>
                        </div>

                        {ref.publicationTitle && (
                          <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                            {ref.publicationTitle}
                          </div>
                        )}

                        {linkedDrug && (
                          <button
                            type="button"
                            onClick={() => onOpenDrug(linkedDrug.id)}
                            className="text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline block"
                          >
                            الدواء المرتبط: {linkedDrug.brandName || linkedDrug.genericName}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(ref.id);
                            setDrugId(ref.drugId || '');
                            setSourceName(ref.sourceName);
                            setSourceType(ref.sourceType);
                            setPublicationTitle(ref.publicationTitle);
                            setUrl(ref.url);
                            setAuthorOrPublisher(ref.authorOrPublisher);
                            setPublishedDate(ref.publishedDate);
                            setLastReviewedDate(ref.lastReviewedDate);
                            setSupportedSection(ref.supportedSection);
                            setPharmacistNotes(ref.pharmacistNotes);
                            setVerifiedByPharmacist(ref.verifiedByPharmacist);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="تعديل"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void requestDelete({
                              itemName: ref.sourceName || 'مرجع طبي',
                              itemType: 'مرجع طبي',
                              impactNote: ref.drugId
                                ? 'مرجع مرتبط بملف دواء مسجّل؛ لن يُحذف الدواء نفسه.'
                                : undefined,
                              recoverable: true,
                              onConfirm: async () => {
                                await deleteMedicalReference(ref.id);
                                await onDataChanged();
                              },
                            });
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          title="حذف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {hasRichTextContent(ref.pharmacistNotes) && (
                      <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        <FormattedText text={ref.pharmacistNotes} />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-3">
                        {ref.supportedSection && <span>القسم: {ref.supportedSection}</span>}
                        {ref.authorOrPublisher && <span>الناشر: {ref.authorOrPublisher}</span>}
                        {ref.publishedDate && <span className="font-mono">النشر: {ref.publishedDate}</span>}
                        {ref.lastReviewedDate && (
                          <span className="font-mono">المراجعة: {ref.lastReviewedDate}</span>
                        )}
                      </div>

                      {ref.url && (
                        <a
                          href={ref.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 font-semibold hover:underline"
                        >
                          <span>فتح المرجع</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
