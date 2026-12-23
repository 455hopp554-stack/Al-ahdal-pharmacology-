import React, { useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  FileText,
  Lock,
  NotebookPen,
  Paperclip,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { DrugFull, NoteAttachment, PharmacistNote } from '../types/pharmacology';
import { deleteNote, saveNote, togglePinNote } from '../db/database';
import { useConfirmDelete } from '../components/DoubleConfirmDeleteProvider';
import { BlobImage } from '../components/BlobImage';
import { RichTextEditor } from '../components/RichTextEditor';
import { FormattedText } from '../components/FormattedText';
import { hasRichTextContent, stripRichTextFormatting } from '../utils/richText';
import { openInlineImagesLightbox } from '../utils/drugLightboxBridge';

interface NotesViewProps {
  notes: PharmacistNote[];
  noteAttachments?: NoteAttachment[];
  drugs: DrugFull[];
  onOpenDrug: (drugId: string) => void;
  onDataChanged: () => Promise<void>;
}

const NOTE_CATEGORIES = [
  'عامة',
  'بروتوكول صرف',
  'تداخل دوائي',
  'حمل ورضاعة',
  'تعديل الجرعات',
  'مخزون وشركات',
];

function downloadAttachment(att: NoteAttachment) {
  const url = URL.createObjectURL(att.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = att.fileName || 'attachment';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const NotesView: React.FC<NotesViewProps> = ({
  notes,
  noteAttachments = [],
  drugs,
  onOpenDrug,
  onDataChanged,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [drugId, setDrugId] = useState<string>('');
  const [category, setCategory] = useState<string>('عامة');
  const [pinned, setPinned] = useState<boolean>(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [removeAttachmentIds, setRemoveAttachmentIds] = useState<string[]>([]);

  const { requestDelete } = useConfirmDelete();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [saving, setSaving] = useState(false);

  const drugMap = useMemo(() => new Map(drugs.map((d) => [d.id, d])), [drugs]);

  const attachmentsByNote = useMemo(() => {
    const map = new Map<string, NoteAttachment[]>();
    for (const att of noteAttachments) {
      const arr = map.get(att.noteId) || [];
      arr.push(att);
      map.set(att.noteId, arr);
    }
    return map;
  }, [noteAttachments]);

  const existingEditingAttachments = useMemo(() => {
    if (!editingId) return [];
    return (attachmentsByNote.get(editingId) || []).filter(
      (a) => !removeAttachmentIds.includes(a.id)
    );
  }, [editingId, attachmentsByNote, removeAttachmentIds]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => {
      const cat = n.category || 'عامة';
      if (categoryFilter !== 'all' && cat !== categoryFilter) return false;
      if (!q) return true;
      const linked = n.drugId ? drugMap.get(n.drugId) : null;
      const hay = `${n.title} ${stripRichTextFormatting(n.content)} ${cat} ${linked?.brandName || ''} ${linked?.genericName || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [notes, categoryFilter, search, drugMap]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setContent('');
    setDrugId('');
    setCategory('عامة');
    setPinned(false);
    setPendingFiles([]);
    setRemoveAttachmentIds([]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !hasRichTextContent(content) && pendingFiles.length === 0) return;
    setSaving(true);
    try {
      await saveNote({
        id: editingId || undefined,
        drugId: drugId || null,
        title: title.trim() || 'ملاحظة بدون عنوان',
        content: content.trim(),
        category,
        pinned,
        newAttachments: pendingFiles.map((file) => ({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          blob: file,
        })),
        removeAttachmentIds,
      });
      resetForm();
      await onDataChanged();
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (note: PharmacistNote) => {
    setEditingId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setDrugId(note.drugId || '');
    setCategory(note.category || 'عامة');
    setPinned(Boolean(note.pinned));
    setPendingFiles([]);
    setRemoveAttachmentIds([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            دفتر ملاحظات الصيدلي ({notes.length})
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            سجّل بروتوكولات الصرف، التنبيهات السريرية، والمرفقات والصور الخاصة مع التثبيت والتصنيف والبحث الفوري
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-[11px] font-medium text-slate-600 dark:text-slate-300 self-start">
          <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>ملاحظات شخصية محفوظة محلياً على جهازك</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {editingId ? 'تعديل الملاحظة' : 'إضافة ملاحظة جديدة'}
          </h2>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              عنوان الملاحظة
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: بروتوكول جرعة الأطفال، تنبيه تداخل..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                تصنيف الملاحظة
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                {NOTE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                ربط بدواء (اختياري)
              </label>
              <select
                value={drugId}
                onChange={(e) => setDrugId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">ملاحظة عامة</option>
                {drugs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.brandName || d.genericName}
                    {d.strength ? ` (${d.strength})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              محتوى الملاحظة
            </label>
            <RichTextEditor
              rows={5}
              toolbarMode="docked"
              value={content}
              onChange={setContent}
              placeholder="اكتب ملاحظتك الصيدلانية هنا..."
              ariaLabel="محتوى الملاحظة"
            />
          </div>

          {/* Attachments uploader */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              إرفاق صور أو ملفات (اختياري)
            </label>
            <label className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 hover:border-sky-500 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <Paperclip className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>اختر صوراً أو ملفات لإرفاقها بالملاحظة</span>
              <input
                type="file"
                multiple
                accept="image/*,.pdf,.txt,.doc,.docx"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  if (files.length > 0) {
                    setPendingFiles((prev) => [...prev, ...files]);
                  }
                  e.target.value = '';
                }}
              />
            </label>

            {existingEditingAttachments.length > 0 && (
              <div className="space-y-1.5">
                {existingEditingAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs"
                  >
                    <span className="truncate">{att.fileName}</span>
                    <button
                      type="button"
                      onClick={() => setRemoveAttachmentIds((prev) => [...prev, att.id])}
                      className="text-rose-600 hover:underline shrink-0"
                    >
                      حذف المرفق
                    </button>
                  </div>
                ))}
              </div>
            )}

            {pendingFiles.length > 0 && (
              <div className="space-y-1.5">
                {pendingFiles.map((file, idx) => (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-xs"
                  >
                    <span className="truncate">{file.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-slate-500 hover:text-rose-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
              className="accent-sky-600"
            />
            <span>تثبيت الملاحظة في أعلى القائمة</span>
          </label>

          <div className="flex items-center justify-end gap-2">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                إلغاء التعديل
              </button>
            )}
            <button
              type="submit"
              disabled={saving || (!title.trim() && !hasRichTextContent(content) && pendingFiles.length === 0)}
              className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ...' : editingId ? 'تحديث الملاحظة' : 'حفظ الملاحظة'}</span>
            </button>
          </div>
        </form>

        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث داخل الملاحظات..."
                className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium"
            >
              <option value="all">كل التصنيفات</option>
              {NOTE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {filteredNotes.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
              <NotebookPen className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                لا توجد ملاحظات مسجلة
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                أضف أول ملاحظة صيدلانية من النموذج المجاور.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredNotes.map((note) => {
                const linkedDrug = note.drugId ? drugMap.get(note.drugId) : null;
                const noteAtts = attachmentsByNote.get(note.id) || [];
                return (
                  <article
                    key={note.id}
                    className={`bg-white dark:bg-slate-900 border rounded-2xl p-5 space-y-3 ${
                      note.pinned
                        ? 'border-sky-300 dark:border-sky-800'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {note.pinned && (
                            <Pin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 fill-current shrink-0" />
                          )}
                          <h3 className="text-base font-bold text-slate-900 dark:text-white">
                            {note.title}
                          </h3>
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                            {note.category || 'عامة'}
                          </span>
                        </div>
                        {linkedDrug && (
                          <button
                            type="button"
                            onClick={() => onOpenDrug(linkedDrug.id)}
                            className="text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline block"
                          >
                            مرتبط بالدواء: {linkedDrug.brandName || linkedDrug.genericName}
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await togglePinNote(note.id);
                            await onDataChanged();
                          }}
                          className={`p-1.5 rounded-lg transition-colors ${
                            note.pinned
                              ? 'text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/40'
                              : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                          title={note.pinned ? 'إلغاء التثبيت' : 'تثبيت الملاحظة'}
                        >
                          <Pin className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(note)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="تعديل"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void requestDelete({
                              itemName: note.title || 'ملاحظة بدون عنوان',
                              itemType: 'ملاحظة صيدلانية',
                              impactNote:
                                noteAtts.length > 0
                                  ? `تحتوي على ${noteAtts.length} مرفق سيتم حذفها مع الملاحظة.`
                                  : undefined,
                              recoverable: true,
                              onConfirm: async () => {
                                await deleteNote(note.id);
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

                    {hasRichTextContent(note.content) && (
                      <div className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        <FormattedText text={note.content} />
                      </div>
                    )}

                    {noteAtts.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        <div className="text-[11px] font-semibold text-slate-500">
                          المرفقات ({noteAtts.length})
                        </div>
                        <div className="flex flex-wrap gap-2.5">
                          {noteAtts.map((att) => {
                            const isImg = att.mimeType.startsWith('image/');
                            return (
                              <div
                                key={att.id}
                                className="flex items-center gap-2 p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs max-w-xs"
                              >
                                {isImg ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openInlineImagesLightbox(
                                        noteAtts
                                          .filter((a) => a.mimeType.startsWith('image/'))
                                          .map((a) => ({
                                            id: a.id,
                                            blob: a.blob,
                                            title: a.fileName,
                                          })),
                                        noteAtts
                                          .filter((a) => a.mimeType.startsWith('image/'))
                                          .findIndex((a) => a.id === att.id)
                                      )
                                    }
                                    className="w-12 h-12 rounded-lg overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 cursor-zoom-in"
                                    title="تكبير الصورة"
                                    aria-label={`تكبير ${att.fileName}`}
                                  >
                                    <BlobImage blob={att.blob} alt={att.fileName} />
                                  </button>
                                ) : (
                                  <FileText className="w-5 h-5 text-sky-600 shrink-0" />
                                )}
                                <span className="truncate max-w-[140px]">{att.fileName}</span>
                                <button
                                  type="button"
                                  onClick={() => downloadAttachment(att)}
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-sky-600 dark:text-sky-400 shrink-0"
                                  title="تنزيل المرفق"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400 pt-1">
                      <span>الإنشاء: {new Date(note.createdAt).toLocaleString('ar-EG')}</span>
                      <span>آخر تعديل: {new Date(note.updatedAt).toLocaleString('ar-EG')}</span>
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
