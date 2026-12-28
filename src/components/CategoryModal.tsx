import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, FolderInput, X } from 'lucide-react';
import type { Category, DrugFull } from '../types/pharmacology';
import {
  capitalizeFirstLetter,
  deleteCategorySafely,
  getDescendantCategoryIds,
  moveCategory,
  saveCategory,
  type DeleteCategoryStrategy,
} from '../db/database';
import { useConfirmDelete } from './DoubleConfirmDeleteProvider';
import {
  buildCategoryTree,
  flattenCategoryTree,
  getFiveLevelAncestry,
  getOrderedSubtreeUnderParent,
  hasDuplicateCategorySibling,
  splitCategoriesByFiveLevels,
} from '../utils/categoriesTree';
import { CATEGORY_ICON_OPTIONS } from './CategoryIcon';
import { RichTextEditor } from './RichTextEditor';
import { buildCategoryPathLabel, getLinkedSiblingCategories } from '../utils/multiCategoryDrug';

export type CategoryLevelMode = 'main' | 'sub' | 'deep' | 'fine' | 'detail';

export type CategoryModalState =
  | { mode: 'create'; parentId: string | null; levelMode?: CategoryLevelMode }
  | { mode: 'edit'; category: Category }
  | { mode: 'move'; category: Category }
  | { mode: 'delete'; category: Category }
  | null;

interface CategoryModalProps {
  state: CategoryModalState;
  categories: Category[];
  drugs: DrugFull[];
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
}

function formatCategoryOptionLabel(cat: Pick<Category, 'nameEn' | 'nameAr'>): string {
  const en = typeof cat.nameEn === 'string' ? cat.nameEn.trim() : '';
  const ar = typeof cat.nameAr === 'string' ? cat.nameAr.trim() : '';
  if (en && ar && ar.toLowerCase() !== en.toLowerCase()) {
    return `${en} — ${ar}`;
  }
  return en || ar || '';
}

export const CategoryModal: React.FC<CategoryModalProps> = ({
  state,
  categories,
  drugs,
  onClose,
  onSuccess,
}) => {
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('folder');
  const [parentId, setParentId] = useState<string | null>(null);
  const [selectedMainForSubOrDeep, setSelectedMainForSubOrDeep] = useState<string>('');
  const [selectedSubForDeep, setSelectedSubForDeep] = useState<string>('');
  const [selectedDeepForFine, setSelectedDeepForFine] = useState<string>('');
  const [selectedFineForDetail, setSelectedFineForDetail] = useState<string>('');
  const [selectedDetailParentId, setSelectedDetailParentId] = useState<string>('');
  const [moveTargetId, setMoveTargetId] = useState<string | null>(null);
  const [deleteMode, setDeleteMode] = useState<'move-to-parent' | 'move-to-category' | 'delete-all'>('move-to-parent');
  const [deleteTargetCatId, setDeleteTargetCatId] = useState<string | null>(null);
  const { requestDelete } = useConfirmDelete();
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const flatTree = useMemo(() => {
    const tree = buildCategoryTree(categories, drugs);
    return flattenCategoryTree(tree);
  }, [categories, drugs]);

  const { mainCategories, subCategories, deepCategories, fineCategories } = useMemo(
    () => splitCategoriesByFiveLevels(categories),
    [categories]
  );

  useEffect(() => {
    setError('');
    setConfirmDeleteAll(false);
    if (!state) return;

    if (state.mode === 'create') {
      setNameAr('');
      setNameEn('');
      setDescription('');
      setIcon('folder');

      const levelMode = state.levelMode;
      if (levelMode === 'main') {
        setParentId(null);
        setSelectedMainForSubOrDeep('');
        setSelectedSubForDeep('');
        setSelectedDeepForFine('');
        setSelectedFineForDetail('');
        setSelectedDetailParentId('');
      } else if (levelMode === 'sub') {
        const ancestry = getFiveLevelAncestry(state.parentId, categories);
        const initMain = ancestry.mainId || '';
        setSelectedMainForSubOrDeep(initMain);
        setSelectedSubForDeep('');
        setSelectedDeepForFine('');
        setSelectedFineForDetail('');
        setSelectedDetailParentId('');
        setParentId(initMain || null);
      } else if (levelMode === 'deep') {
        const ancestry = getFiveLevelAncestry(state.parentId, categories);
        const initMain = ancestry.mainId || '';
        const initSub = ancestry.subId || '';
        setSelectedMainForSubOrDeep(initMain);
        setSelectedSubForDeep(initSub);
        setSelectedDeepForFine('');
        setSelectedFineForDetail('');
        setSelectedDetailParentId('');
        setParentId(initSub || null);
      } else if (levelMode === 'fine') {
        const ancestry = getFiveLevelAncestry(state.parentId, categories);
        const initMain = ancestry.mainId || '';
        const initSub = ancestry.subId || '';
        const initDeep = ancestry.deepId || '';
        setSelectedMainForSubOrDeep(initMain);
        setSelectedSubForDeep(initSub);
        setSelectedDeepForFine(initDeep);
        setSelectedFineForDetail('');
        setSelectedDetailParentId('');
        setParentId(initDeep || null);
      } else if (levelMode === 'detail') {
        const ancestry = getFiveLevelAncestry(state.parentId, categories);
        const initMain = ancestry.mainId || '';
        const initSub = ancestry.subId || '';
        const initDeep = ancestry.deepId || '';
        const initFine = ancestry.fineId || '';
        const initDetail = ancestry.detailId || '';
        setSelectedMainForSubOrDeep(initMain);
        setSelectedSubForDeep(initSub);
        setSelectedDeepForFine(initDeep);
        setSelectedFineForDetail(initFine);
        setSelectedDetailParentId(initDetail);
        setParentId(initDetail || initFine || null);
      } else {
        setParentId(state.parentId);
        setSelectedMainForSubOrDeep('');
        setSelectedSubForDeep('');
        setSelectedDeepForFine('');
        setSelectedFineForDetail('');
        setSelectedDetailParentId('');
      }
    } else if (state.mode === 'edit') {
      setNameEn(state.category.nameEn ? capitalizeFirstLetter(state.category.nameEn) : '');
      setNameAr(state.category.nameAr ? capitalizeFirstLetter(state.category.nameAr) : '');
      setDescription(state.category.description || '');
      setIcon(state.category.icon || 'folder');
      setParentId(state.category.parentId);
    } else if (state.mode === 'move') {
      setMoveTargetId(state.category.parentId);
    } else if (state.mode === 'delete') {
      setDeleteMode('move-to-parent');
      setDeleteTargetCatId(null);
    }
  }, [state, categories]);

  const excludedForMove = useMemo(() => {
    if (!state || (state.mode !== 'move' && state.mode !== 'edit' && state.mode !== 'delete')) {
      return new Set<string>();
    }
    const targetId = state.category.id;
    const desc = getDescendantCategoryIds(targetId, categories);
    desc.add(targetId);
    return desc;
  }, [state, categories]);

  const affectedCounts = useMemo(() => {
    if (!state || state.mode !== 'delete') {
      return { directDrugs: 0, totalDrugs: 0, subCategories: 0 };
    }
    const desc = getDescendantCategoryIds(state.category.id, categories);
    const directDrugs = drugs.filter((d) => d.categoryId === state.category.id).length;
    const totalDrugs = drugs.filter(
      (d) => d.categoryId === state.category.id || (d.categoryId && desc.has(d.categoryId))
    ).length;
    return { directDrugs, totalDrugs, subCategories: desc.size };
  }, [state, categories, drugs]);

  const filteredSubForDeep = useMemo(() => {
    if (!selectedMainForSubOrDeep) return [];
    return subCategories.filter((c) => c.parentId === selectedMainForSubOrDeep);
  }, [subCategories, selectedMainForSubOrDeep]);

  const filteredDeepForFine = useMemo(() => {
    if (!selectedSubForDeep) return [];
    return deepCategories.filter((c) => c.parentId === selectedSubForDeep);
  }, [deepCategories, selectedSubForDeep]);

  const filteredFineForDetail = useMemo(() => {
    if (!selectedDeepForFine) return [];
    return fineCategories.filter((c) => c.parentId === selectedDeepForFine);
  }, [fineCategories, selectedDeepForFine]);

  const detailSubtreeOptions = useMemo(() => {
    if (!selectedFineForDetail) return [];
    return getOrderedSubtreeUnderParent(selectedFineForDetail, categories);
  }, [selectedFineForDetail, categories]);

  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, saving, onClose]);

  if (!state) return null;

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state.mode !== 'create' && state.mode !== 'edit') return;
    if (!nameEn.trim() && !nameAr.trim()) {
      setError('يرجى إدخال اسم التصنيف بالإنجليزية أو العربية.');
      return;
    }

    let effectiveParentId = parentId;
    if (state.mode === 'create' && state.levelMode === 'main') {
      effectiveParentId = null;
    } else if (state.mode === 'create' && state.levelMode === 'sub') {
      if (!selectedMainForSubOrDeep) {
        setError('يرجى اختيار التصنيف الرئيسي الذي سيندرج تحته التصنيف الفرعي.');
        return;
      }
      effectiveParentId = selectedMainForSubOrDeep;
    } else if (state.mode === 'create' && state.levelMode === 'deep') {
      if (!selectedMainForSubOrDeep) {
        setError('يرجى اختيار التصنيف الرئيسي أولاً.');
        return;
      }
      if (!selectedSubForDeep) {
        setError('يرجى اختيار التصنيف الفرعي الذي سيندرج تحته التصنيف العميق.');
        return;
      }
      effectiveParentId = selectedSubForDeep;
    } else if (state.mode === 'create' && state.levelMode === 'fine') {
      if (!selectedMainForSubOrDeep) {
        setError('يرجى اختيار التصنيف الرئيسي أولاً.');
        return;
      }
      if (!selectedSubForDeep) {
        setError('يرجى اختيار التصنيف الفرعي أولاً.');
        return;
      }
      if (!selectedDeepForFine) {
        setError('يرجى اختيار التصنيف العميق الذي سيندرج تحته التصنيف الأدق.');
        return;
      }
      effectiveParentId = selectedDeepForFine;
    } else if (state.mode === 'create' && state.levelMode === 'detail') {
      if (!selectedMainForSubOrDeep) {
        setError('يرجى اختيار التصنيف الشامل أولاً.');
        return;
      }
      if (!selectedSubForDeep) {
        setError('يرجى اختيار التصنيف الفرعي أولاً.');
        return;
      }
      if (!selectedDeepForFine) {
        setError('يرجى اختيار التصنيف العميق أولاً.');
        return;
      }
      if (!selectedFineForDetail) {
        setError('يرجى اختيار التصنيف الأدق الذي سيندرج تحته التصنيف التفصيلي.');
        return;
      }
      effectiveParentId = selectedDetailParentId || selectedFineForDetail;
    }

    const dup = hasDuplicateCategorySibling(
      categories,
      effectiveParentId,
      nameAr.trim(),
      nameEn.trim(),
      state.mode === 'edit' ? state.category.id : undefined
    );
    if (dup) {
      setError(`يوجد بالفعل تصنيف بنفس الاسم "${formatCategoryOptionLabel(dup)}" ضمن هذا المستوى.`);
      return;
    }

    setSaving(true);
    try {
      await saveCategory({
        id: state.mode === 'edit' ? state.category.id : undefined,
        nameAr: nameAr.trim(),
        nameEn: nameEn.trim(),
        description: description.trim(),
        icon,
        parentId: effectiveParentId,
      });
      await onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء الحفظ');
    } finally {
      setSaving(false);
    }
  };

  const handleMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state.mode !== 'move') return;
    setSaving(true);
    try {
      await moveCategory(state.category.id, moveTargetId);
      await onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر نقل التصنيف');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state.mode !== 'delete') return;
    if (deleteMode === 'delete-all' && !confirmDeleteAll) {
      setError('يرجى تأكيد خيار الحذف النهائي أولاً.');
      return;
    }

    const catLabel = state.category.nameAr || state.category.nameEn || 'التصنيف';
    const strategy: DeleteCategoryStrategy =
      deleteMode === 'move-to-parent'
        ? { mode: 'move-to-parent' }
        : deleteMode === 'move-to-category'
          ? { mode: 'move-to-category', targetCategoryId: deleteTargetCatId }
          : { mode: 'delete-all' };

    const linkedSiblings = getLinkedSiblingCategories(state.category.id, categories, false);
    const linkedPaths = linkedSiblings.map((s) => buildCategoryPathLabel(s.id, categories));

    const impactNote =
      deleteMode === 'delete-all'
        ? linkedSiblings.length > 0
          ? `سيُحذف التصنيف مع ${affectedCounts.subCategories} تصنيف فرعي نهائياً. الأدوية غير المرتبطة بتصنيف آخر ستُحذف نهائياً (${affectedCounts.totalDrugs} دواء متأثر إجمالاً)، بينما الأدوية المرتبطة باستمرار مع تصنيفات باقية لن تُحذف وستبقى محفوظة فيها.`
          : `سيُحذف ${affectedCounts.subCategories} تصنيف فرعي و${affectedCounts.totalDrugs} دواء مرتبط نهائياً مع جميع صورهم وملاحظاتهم.`
        : `سيتم الحفاظ على ${affectedCounts.subCategories} تصنيف فرعي و${affectedCounts.totalDrugs} دواء ونقلها بأمان قبل حذف التصنيف.`;

    await requestDelete({
      itemName: catLabel,
      itemType: state.category.parentId ? 'تصنيف فرعي' : 'تصنيف رئيسي',
      firstTitle: 'طلب حذف التصنيف',
      firstCancelLabel: 'إلغاء',
      firstContinueLabel: 'متابعة الحذف',
      firstWarning:
        'لم يتم حذف التصنيف بعد — راجع تفاصيل الأثر أدناه بعناية قبل المتابعة إلى التأكيد النهائي.',
      finalTitle: 'تأكيد حذف التصنيف نهائياً؟',
      finalCancelLabel: 'تراجع',
      finalConfirmLabel: 'نعم، حذف التصنيف',
      impactNote,
      detailsList:
        linkedPaths.length > 0
          ? {
              title: 'التصنيفات المرتبطة بشكل مستمر بهذا التصنيف (لن تُحذف):',
              items: linkedPaths,
            }
          : undefined,
      bulkSummary:
        deleteMode === 'delete-all' && affectedCounts.totalDrugs > 0
          ? { count: affectedCounts.totalDrugs + affectedCounts.subCategories + 1 }
          : undefined,
      recoverable: deleteMode !== 'delete-all',
      onConfirm: async () => {
        setSaving(true);
        try {
          await deleteCategorySafely(state.category.id, strategy);
          await onSuccess();
          onClose();
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'تعذر حذف التصنيف';
          setError(msg);
          throw new Error(msg);
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const parentCat =
    state.mode === 'create' && state.parentId
      ? categories.find((c) => c.id === state.parentId)
      : null;

  const createTitle =
    state.mode === 'create'
      ? state.levelMode === 'main'
        ? 'إضافة التصنيف الرئيسي'
        : state.levelMode === 'sub'
          ? 'إضافة التصنيف الفرعي'
          : state.levelMode === 'deep'
            ? 'إضافة التصنيف العميق'
            : state.levelMode === 'fine'
              ? 'إضافة تصنيف أدق'
              : state.levelMode === 'detail'
                ? 'إضافة تصنيف تفصيلي'
                : parentCat
                  ? `إضافة تصنيف فرعي داخل "${formatCategoryOptionLabel(parentCat)}"`
                  : 'إضافة تصنيف رئيسي جديد'
      : '';

  const modalContent = (
    <div
      className="fixed inset-0 z-50 w-full max-w-full h-[100dvh] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-2 sm:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[calc(100vw-1rem)] sm:max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden max-h-[calc(100dvh-1rem)] sm:max-h-[92dvh] flex flex-col">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <h2
            dir="auto"
            className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white min-w-0 flex-1 leading-snug whitespace-normal break-words [overflow-wrap:anywhere]"
          >
            {state.mode === 'create' && createTitle}
            {state.mode === 'edit' && `تعديل التصنيف: ${formatCategoryOptionLabel(state.category)}`}
            {state.mode === 'move' && `نقل التصنيف: ${formatCategoryOptionLabel(state.category)}`}
            {state.mode === 'delete' && `حذف التصنيف: ${formatCategoryOptionLabel(state.category)}`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {(state.mode === 'create' || state.mode === 'edit') && (
          <form onSubmit={handleSubmitForm} className="p-4 sm:p-6 space-y-4 overflow-y-auto overscroll-contain flex-1">
            {error && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm">
                {error}
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                اسم التصنيف بالإنجليزية (English Classification Name)
              </label>
              <input
                type="text"
                dir="ltr"
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                placeholder={
                  state.mode === 'create' && state.levelMode === 'main'
                    ? 'e.g. Gastrointestinal Drugs, Antibiotics...'
                    : state.mode === 'create' && state.levelMode === 'sub'
                      ? 'e.g. Proton Pump Inhibitors (PPIs), Penicillins...'
                      : state.mode === 'create' && state.levelMode === 'deep'
                        ? 'e.g. Extended-Spectrum Penicillins...'
                        : state.mode === 'create' && state.levelMode === 'fine'
                          ? 'e.g. Beta-Lactamase Resistant Penicillins...'
                          : state.mode === 'create' && state.levelMode === 'detail'
                            ? 'e.g. Oral Adult Formulations, IV Injections...'
                            : 'e.g. Proton Pump Inhibitors (PPIs)'
                }
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm text-left placeholder:text-left focus:outline-none focus:ring-2 focus:ring-sky-500"
                autoFocus
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                اسم التصنيف بالعربية (Arabic Classification Name)
              </label>
              <input
                type="text"
                dir="rtl"
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                placeholder={
                  state.mode === 'create' && state.levelMode === 'main'
                    ? 'مثال: أدوية الجهاز الهضمي، المضادات الحيوية...'
                    : state.mode === 'create' && state.levelMode === 'sub'
                      ? 'مثال: مثبطات مضخة البروتون، البنسلينات...'
                      : state.mode === 'create' && state.levelMode === 'deep'
                        ? 'مثال: مثبطات الجيل الثاني، البنسلينات واسعة الطيف...'
                        : state.mode === 'create' && state.levelMode === 'fine'
                          ? 'مثال: بنسلينات مقاومة للبيتا لاكتاماز...'
                          : state.mode === 'create' && state.levelMode === 'detail'
                            ? 'مثال: تركيبات فموية للبالغين، حقن وريدية...'
                            : 'مثال: أدوية المعدة، مثبطات مضخة البروتون...'
                }
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {state.mode === 'create' && state.levelMode === 'main' && (
              <div className="p-3 rounded-lg bg-sky-50/80 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800 text-xs text-sky-900 dark:text-sky-200">
                سيتم حفظ هذا التصنيف في <strong>المستوى الرئيسي (الجذر)</strong> ليظهر بأيقونة مستقلة تندرج تحتها التصنيفات الفرعية.
              </div>
            )}

            {state.mode === 'create' && state.levelMode === 'sub' && (
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  التصنيف الرئيسي الأب <span className="text-rose-500">*</span>
                </label>
                <select
                  value={selectedMainForSubOrDeep}
                  onChange={(e) => {
                    setSelectedMainForSubOrDeep(e.target.value);
                    setParentId(e.target.value || null);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                >
                  <option value="">اختر التصنيف الرئيسي...</option>
                  {mainCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {formatCategoryOptionLabel(cat)}
                    </option>
                  ))}
                </select>
                {mainCategories.length === 0 && (
                  <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-300">
                    لا يوجد تصنيف رئيسي حالياً. أضف التصنيف الرئيسي أولاً.
                  </p>
                )}
              </div>
            )}

            {state.mode === 'create' && state.levelMode === 'deep' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    1. التصنيف الرئيسي <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={selectedMainForSubOrDeep}
                    onChange={(e) => {
                      const nextMain = e.target.value;
                      setSelectedMainForSubOrDeep(nextMain);
                      setSelectedSubForDeep('');
                      setParentId(null);
                    }}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="">اختر الرئيسي...</option>
                    {mainCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {formatCategoryOptionLabel(cat)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    2. التصنيف الفرعي <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={selectedSubForDeep}
                    disabled={!selectedMainForSubOrDeep}
                    onChange={(e) => {
                      setSelectedSubForDeep(e.target.value);
                      setParentId(e.target.value || null);
                    }}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-50"
                  >
                    <option value="">اختر الفرعي...</option>
                    {filteredSubForDeep.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {formatCategoryOptionLabel(cat)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {state.mode === 'create' && state.levelMode === 'fine' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      1. التصنيف الشامل <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={selectedMainForSubOrDeep}
                      onChange={(e) => {
                        const nextMain = e.target.value;
                        setSelectedMainForSubOrDeep(nextMain);
                        setSelectedSubForDeep('');
                        setSelectedDeepForFine('');
                        setParentId(null);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-violet-500"
                    >
                      <option value="">اختر الشامل...</option>
                      {mainCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {formatCategoryOptionLabel(cat)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      2. التصنيف الفرعي <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={selectedSubForDeep}
                      disabled={!selectedMainForSubOrDeep}
                      onChange={(e) => {
                        setSelectedSubForDeep(e.target.value);
                        setSelectedDeepForFine('');
                        setParentId(null);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-violet-500 disabled:opacity-50"
                    >
                      <option value="">اختر الفرعي...</option>
                      {filteredSubForDeep.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {formatCategoryOptionLabel(cat)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      3. التصنيف العميق <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={selectedDeepForFine}
                      disabled={!selectedSubForDeep}
                      onChange={(e) => {
                        setSelectedDeepForFine(e.target.value);
                        setParentId(e.target.value || null);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-violet-500 disabled:opacity-50"
                    >
                      <option value="">اختر العميق...</option>
                      {filteredDeepForFine.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {formatCategoryOptionLabel(cat)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {deepCategories.length === 0 && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    لا يوجد تصنيف عميق حالياً. أضف تصنيفاً عميقاً أولاً ليندرج تحته التصنيف الأدق.
                  </p>
                )}
              </div>
            )}

            {state.mode === 'create' && state.levelMode === 'detail' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      1. التصنيف الشامل <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={selectedMainForSubOrDeep}
                      onChange={(e) => {
                        const nextMain = e.target.value;
                        setSelectedMainForSubOrDeep(nextMain);
                        setSelectedSubForDeep('');
                        setSelectedDeepForFine('');
                        setSelectedFineForDetail('');
                        setSelectedDetailParentId('');
                        setParentId(null);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">اختر الشامل...</option>
                      {mainCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {formatCategoryOptionLabel(cat)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      2. التصنيف الفرعي <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={selectedSubForDeep}
                      disabled={!selectedMainForSubOrDeep}
                      onChange={(e) => {
                        setSelectedSubForDeep(e.target.value);
                        setSelectedDeepForFine('');
                        setSelectedFineForDetail('');
                        setSelectedDetailParentId('');
                        setParentId(null);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-50"
                    >
                      <option value="">اختر الفرعي...</option>
                      {filteredSubForDeep.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {formatCategoryOptionLabel(cat)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      3. التصنيف العميق <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={selectedDeepForFine}
                      disabled={!selectedSubForDeep}
                      onChange={(e) => {
                        setSelectedDeepForFine(e.target.value);
                        setSelectedFineForDetail('');
                        setSelectedDetailParentId('');
                        setParentId(null);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-50"
                    >
                      <option value="">اختر العميق...</option>
                      {filteredDeepForFine.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {formatCategoryOptionLabel(cat)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      4. التصنيف الأدق <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={selectedFineForDetail}
                      disabled={!selectedDeepForFine}
                      onChange={(e) => {
                        const nextFine = e.target.value;
                        setSelectedFineForDetail(nextFine);
                        setSelectedDetailParentId('');
                        setParentId(nextFine || null);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-50"
                    >
                      <option value="">اختر الأدق...</option>
                      {filteredFineForDetail.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {formatCategoryOptionLabel(cat)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {selectedFineForDetail && detailSubtreeOptions.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      موقع الإدراج التفصيلي (اختياري — للإضافة كمستوى فرعي داخل تصنيف تفصيلي)
                    </label>
                    <select
                      value={selectedDetailParentId}
                      onChange={(e) => {
                        const nextParent = e.target.value;
                        setSelectedDetailParentId(nextParent);
                        setParentId(nextParent || selectedFineForDetail);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/40 dark:bg-slate-950 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="">مباشرة تحت التصنيف الأدق</option>
                      {detailSubtreeOptions.map((item) => (
                        <option key={item.category.id} value={item.category.id}>
                          {'— '.repeat(item.relativeDepth + 1)}
                          {formatCategoryOptionLabel(item.category)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {fineCategories.length === 0 && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    لا يوجد تصنيف أدق حالياً. أضف تصنيفاً أدق أولاً ليندرج تحته التصنيف التفصيلي.
                  </p>
                )}
              </div>
            )}

            {(state.mode === 'edit' || (state.mode === 'create' && !state.levelMode)) && (
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  التصنيف الأب (اختياري — اتركه رئيسياً لإضافته في الجذر)
                </label>
                <select
                  value={parentId || ''}
                  onChange={(e) => setParentId(e.target.value || null)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                >
                  <option value="">تصنيف رئيسي (المستوى الأعلى)</option>
                  {flatTree
                    .filter((item) => !excludedForMove.has(item.category.id))
                    .map((item) => (
                      <option key={item.category.id} value={item.category.id}>
                        {'— '.repeat(item.depth)}
                        {formatCategoryOptionLabel(item.category)}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                وصف التصنيف (اختياري)
              </label>
              <RichTextEditor
                rows={2}
                compact
                toolbarMode="docked"
                value={description}
                onChange={setDescription}
                placeholder="ملاحظات عامة حول هذا التصنيف الدوائي..."
                ariaLabel="وصف التصنيف"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                أيقونة التصنيف
              </label>
              <div className="grid grid-cols-7 gap-2">
                {CATEGORY_ICON_OPTIONS.map(({ id, label, Icon }) => {
                  const selected = icon === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setIcon(id)}
                      title={label}
                      aria-label={label}
                      className={`h-10 rounded-lg border flex items-center justify-center transition-colors ${
                        selected
                          ? 'border-sky-600 bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 ring-1 ring-sky-500/40'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-lg text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50"
              >
                {saving ? 'جاري الحفظ...' : state.mode === 'edit' ? 'حفظ التعديلات' : 'حفظ التصنيف'}
              </button>
            </div>
          </form>
        )}

        {state.mode === 'move' && (
          <form onSubmit={handleMove} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
            {error && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm">
                {error}
              </div>
            )}
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60 text-sm text-sky-900 dark:text-sky-200">
              <FolderInput className="w-5 h-5 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
              <p className="min-w-0 flex-1 whitespace-normal break-words [overflow-wrap:anywhere] leading-relaxed">
                سيتم نقل التصنيف <strong dir="auto">{formatCategoryOptionLabel(state.category)}</strong> مع جميع تصنيفاته الفرعية والأدوية المرتبطة به إلى الموقع الجديد.
              </p>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                اختر التصنيف الوجهة
              </label>
              <select
                value={moveTargetId || ''}
                onChange={(e) => setMoveTargetId(e.target.value || null)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="">المستوى الرئيسي (تصنيف جذري)</option>
                {flatTree
                  .filter((item) => !excludedForMove.has(item.category.id))
                  .map((item) => (
                    <option key={item.category.id} value={item.category.id}>
                      {'— '.repeat(item.depth)}
                      {formatCategoryOptionLabel(item.category)}
                    </option>
                  ))}
              </select>
            </div>
            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-lg text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50"
              >
                {saving ? 'جاري النقل...' : 'تأكيد النقل'}
              </button>
            </div>
          </form>
        )}

        {state.mode === 'delete' && (
          <form onSubmit={handleDelete} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
            {error && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm">
                {error}
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3 text-sm text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                <p className="font-medium">حماية البيانات عند حذف التصنيف</p>
                <p className="text-xs leading-relaxed">
                  يحتوي هذا التصنيف على <strong className="tabular-nums">{affectedCounts.subCategories}</strong> تصنيف فرعي و{' '}
                  <strong className="tabular-nums">{affectedCounts.totalDrugs}</strong> دواء ({affectedCounts.directDrugs} مباشر). اختر طريقة معالجة البيانات بأمان:
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <input
                  type="radio"
                  name="deleteMode"
                  checked={deleteMode === 'move-to-parent'}
                  onChange={() => setDeleteMode('move-to-parent')}
                  className="mt-1 accent-sky-600"
                />
                <div className="text-sm">
                  <div className="font-medium text-slate-900 dark:text-white">
                    نقل الأدوية والتصنيفات الفرعية إلى التصنيف الأب (أو غير مصنف)
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    يُحذف هذا التصنيف فقط مع الحفاظ التام على جميع الأدوية والتصنيفات الفرعية.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <input
                  type="radio"
                  name="deleteMode"
                  checked={deleteMode === 'move-to-category'}
                  onChange={() => setDeleteMode('move-to-category')}
                  className="mt-1 accent-sky-600"
                />
                <div className="text-sm flex-1">
                  <div className="font-medium text-slate-900 dark:text-white">
                    نقل الأدوية والتصنيفات الفرعية إلى تصنيف آخر محدد
                  </div>
                  {deleteMode === 'move-to-category' && (
                    <select
                      value={deleteTargetCatId || ''}
                      onChange={(e) => setDeleteTargetCatId(e.target.value || null)}
                      className="mt-2 w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      <option value="">غير مصنف</option>
                      {flatTree
                        .filter((item) => !excludedForMove.has(item.category.id))
                        .map((item) => (
                          <option key={item.category.id} value={item.category.id}>
                            {'— '.repeat(item.depth)}
                            {formatCategoryOptionLabel(item.category)}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 cursor-pointer hover:bg-rose-50/40 dark:hover:bg-rose-950/20">
                <input
                  type="radio"
                  name="deleteMode"
                  checked={deleteMode === 'delete-all'}
                  onChange={() => setDeleteMode('delete-all')}
                  className="mt-1 accent-rose-600"
                />
                <div className="text-sm flex-1">
                  <div className="font-medium text-rose-700 dark:text-rose-400">
                    حذف التصنيف مع كافة تصنيفاته الفرعية وأدويته نهائياً
                  </div>
                  {deleteMode === 'delete-all' && (
                    <label className="mt-2 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
                      <input
                        type="checkbox"
                        checked={confirmDeleteAll}
                        onChange={(e) => setConfirmDeleteAll(e.target.checked)}
                        className="accent-rose-600"
                      />
                      <span>أؤكد رغبتي في الحذف النهائي ({affectedCounts.totalDrugs} دواء)</span>
                    </label>
                  )}
                </div>
              </label>
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`px-5 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-50 ${
                  deleteMode === 'delete-all'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-sky-600 hover:bg-sky-700'
                }`}
              >
                {saving ? 'جاري التنفيذ...' : 'تأكيد الحذف'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
