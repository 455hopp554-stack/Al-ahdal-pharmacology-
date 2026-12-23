import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Camera,
  Check,
  ChevronDown,
  Clipboard,
  ClipboardCopy,
  FolderOpen,
  Highlighter,
  ImagePlus,
  Images,
  Indent,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Maximize2,
  MoreHorizontal,
  Outdent,
  Palette,
  Redo2,
  RefreshCw,
  RemoveFormatting,
  Replace,
  Scissors,
  Search,
  Strikethrough,
  Subscript,
  Superscript,
  Table,
  Trash2,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import { useConfirmDelete } from './DoubleConfirmDeleteProvider';
import {
  RICH_HIGHLIGHT_COLORS,
  RICH_TEXT_COLORS,
  convertRichTextToSafeHtml,
  sanitizeRichHtml,
  serializeRichEditorElement,
  type RichHighlightKey,
  type RichTextColorKey,
} from '../utils/richText';
import {
  CUSTOM_HEX_COLORS,
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_PRESETS,
  applyAlignmentToSelection,
  applyDirectionToSelection,
  applyFontStyleToSelection,
  applyHeadingStyleToSelection,
  applyHighlightToSelection,
  applyIndentToSelection,
  applyLineSpacingToSelection,
  applyParagraphSpacing,
  applyTextColorToSelection,
  clearFormattingOnSelection,
  countMatchesInEditor,
  findAndReplaceInEditor,
  insertImageFigureAtSelection,
  insertSafeLinkAtSelection,
  insertTableAtSelection,
  insertWritableParagraphAroundFigure,
  inspectEditorSelectionState,
  modifyCurrentTable,
  readImageFigureMeta,
  removeImageFigure,
  toggleInlineTagOnSelection,
  toggleListOnSelection,
  updateImageFigure,
  type ActiveEditorState,
  type HeadingStyle,
  type InlineImageAlignment,
  type TextAlignment,
} from '../utils/richEditorCommands';
import {
  formatEnglishAroundCursor,
  formatEnglishMedicalText,
  formatRichHtmlEnglishText,
} from '../utils/englishAutoCap';
import {
  InlineImageValidationError,
  processInlineEditorImage,
} from '../utils/richImageUtils';
import {
  openInlineImagesLightbox,
  type LightboxImageItem,
} from '../utils/drugLightboxBridge';
import { CameraCaptureModal } from './CameraCaptureModal';

interface RichTextEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  rows?: number;
  compact?: boolean;
  toolbarMode?: 'docked' | 'auto';
  dir?: 'rtl' | 'ltr' | 'auto';
  className?: string;
  editorClassName?: string;
  ariaLabel?: string;
}

type ActivePanel = 'color' | 'highlight' | 'link' | 'table' | 'find' | 'image' | null;

const INITIAL_STYLE_STATE: ActiveEditorState = {
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
  subscript: false,
  superscript: false,
  fontSizePx: 14,
  heading: 'p',
  listType: null,
  inTable: false,
  hasSelection: false,
  hasAnyFormat: false,
};

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  placeholder,
  rows = 3,
  compact = false,
  toolbarMode = 'docked',
  dir = 'auto',
  className = '',
  editorClassName = '',
  ariaLabel,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const isComposingRef = useRef(false);
  const lastStorageRef = useRef<string>(value || '');
  const savedRangeRef = useRef<Range | null>(null);
  const internalClipboardRef = useRef<{ text: string; html: string } | null>(null);

  // Per-editor undo/redo stack (HTML strings)
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  const [focused, setFocused] = useState(false);
  const [showMoreTools, setShowMoreTools] = useState(false);
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  const [lastColor, setLastColor] = useState<RichTextColorKey | string>('red');
  const [lastHighlight, setLastHighlight] = useState<RichHighlightKey | string>('yellow');
  const [hintText, setHintText] = useState<string>('');
  const [styleState, setStyleState] = useState<ActiveEditorState>(INITIAL_STYLE_STATE);

  // Link popover state
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkLabel, setLinkLabel] = useState('');

  // Table popover state
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);

  // Find & Replace state
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');

  // Inline Image state & refs
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetRef = useRef<HTMLElement | null>(null);
  const selectedFigureRef = useRef<HTMLElement | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [showReplaceMenu, setShowReplaceMenu] = useState(false);
  const [selectedImageMeta, setSelectedImageMeta] = useState<{
    align: InlineImageAlignment;
    widthPercent: number;
    caption: string;
  } | null>(null);

  const hydrateEditorFigures = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    el.querySelectorAll<HTMLElement>('figure[data-rt-img="1"]').forEach((fig) => {
      fig.setAttribute('contenteditable', 'false');
      const wAttr = fig.getAttribute('data-rt-width');
      if (wAttr) {
        const w = parseInt(wAttr, 10);
        if (Number.isFinite(w) && w >= 15 && w <= 100) {
          fig.style.width = `${w}%`;
        }
      }
      const align = fig.getAttribute('data-rt-align');
      if (!align) fig.setAttribute('data-rt-align', 'center');
    });
  }, []);

  const clearSelectedFigure = useCallback(() => {
    const el = editorRef.current;
    if (el) {
      el.querySelectorAll('figure[data-rt-selected="1"]').forEach((fig) => {
        fig.removeAttribute('data-rt-selected');
      });
    }
    selectedFigureRef.current = null;
    setSelectedImageMeta(null);
    setShowReplaceMenu(false);
  }, []);

  const selectImageFigure = useCallback(
    (figure: HTMLElement | null) => {
      const el = editorRef.current;
      if (!el || !figure || !el.contains(figure)) {
        clearSelectedFigure();
        return;
      }
      el.querySelectorAll('figure[data-rt-selected="1"]').forEach((fig) => {
        if (fig !== figure) fig.removeAttribute('data-rt-selected');
      });
      figure.setAttribute('data-rt-selected', '1');
      figure.setAttribute('contenteditable', 'false');
      selectedFigureRef.current = figure;
      const meta = readImageFigureMeta(figure);
      setSelectedImageMeta({
        align: meta.align,
        widthPercent: meta.widthPercent,
        caption: meta.caption,
      });
      setActivePanel(null);
      setShowReplaceMenu(false);
    },
    [clearSelectedFigure]
  );

  const syncHistoryFlags = useCallback(() => {
    setHistoryMeta({
      canUndo: historyIndexRef.current > 0,
      canRedo: historyIndexRef.current >= 0 && historyIndexRef.current < historyRef.current.length - 1,
    });
  }, []);

  const pushHistorySnapshot = useCallback(
    (htmlSnapshot: string) => {
      const stack = historyRef.current;
      const idx = historyIndexRef.current;
      if (idx >= 0 && stack[idx] === htmlSnapshot) return;
      const trimmed = idx >= 0 ? stack.slice(0, idx + 1) : [];
      trimmed.push(htmlSnapshot);
      if (trimmed.length > 40) {
        trimmed.shift();
      }
      historyRef.current = trimmed;
      historyIndexRef.current = trimmed.length - 1;
      syncHistoryFlags();
    },
    [syncHistoryFlags]
  );

  // Initial mount populate
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const html = convertRichTextToSafeHtml(value || '');
    el.innerHTML = html;
    hydrateEditorFigures(el);
    lastStorageRef.current = value || '';
    historyRef.current = [html];
    historyIndexRef.current = 0;
    syncHistoryFlags();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external value changes (Form Undo/Redo, AI Fill, Drug Import, Edit init)
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const normalized = value || '';
    if (normalized === lastStorageRef.current) return;
    lastStorageRef.current = normalized;
    const html = convertRichTextToSafeHtml(normalized);
    el.innerHTML = html;
    hydrateEditorFigures(el);
    clearSelectedFigure();
    pushHistorySnapshot(html);
  }, [value, pushHistorySnapshot, hydrateEditorFigures, clearSelectedFigure]);

  const saveCurrentDomRange = useCallback(() => {
    const el = editorRef.current;
    if (!el || typeof window === 'undefined') return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (el.contains(range.startContainer) && el.contains(range.endContainer)) {
      savedRangeRef.current = range.cloneRange();
      setStyleState(inspectEditorSelectionState(el));
    }
  }, []);

  const restoreDomRange = useCallback((): Range | null => {
    const el = editorRef.current;
    if (!el || typeof window === 'undefined') return null;
    const sel = window.getSelection();
    if (!sel) return null;

    if (sel.rangeCount > 0) {
      const live = sel.getRangeAt(0);
      if (el.contains(live.startContainer) && el.contains(live.endContainer)) {
        return live;
      }
    }

    const saved = savedRangeRef.current;
    if (saved && el.contains(saved.startContainer) && el.contains(saved.endContainer)) {
      el.focus({ preventScroll: true });
      sel.removeAllRanges();
      sel.addRange(saved);
      return saved;
    }

    el.focus({ preventScroll: true });
    const fallbackRange = el.ownerDocument.createRange();
    fallbackRange.selectNodeContents(el);
    fallbackRange.collapse(false);
    sel.removeAllRanges();
    sel.addRange(fallbackRange);
    return fallbackRange;
  }, []);

  useEffect(() => {
    const onSelectionChange = () => saveCurrentDomRange();
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [saveCurrentDomRange]);

  // Close popovers and image selection when clicking outside editor wrapper (ignore portal camera modal)
  useEffect(() => {
    if (!activePanel && !selectedImageMeta) return;
    const onPointerDownOutside = (e: MouseEvent | TouchEvent) => {
      if (cameraOpen) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[role="dialog"]')) return;
      if (wrapperRef.current && target && !wrapperRef.current.contains(target)) {
        setActivePanel(null);
        clearSelectedFigure();
      }
    };
    document.addEventListener('mousedown', onPointerDownOutside);
    document.addEventListener('touchstart', onPointerDownOutside);
    return () => {
      document.removeEventListener('mousedown', onPointerDownOutside);
      document.removeEventListener('touchstart', onPointerDownOutside);
    };
  }, [activePanel, selectedImageMeta, cameraOpen, clearSelectedFigure]);

  useEffect(() => {
    if (!hintText) return;
    const t = window.setTimeout(() => setHintText(''), 2600);
    return () => window.clearTimeout(t);
  }, [hintText]);

  const emitChangeFromDom = useCallback(
    (recordHistory = true) => {
      const el = editorRef.current;
      if (!el) return;
      const sanitizedHtml = sanitizeRichHtml(el.innerHTML);
      if (recordHistory) {
        pushHistorySnapshot(sanitizedHtml);
      }
      const nextStorage = serializeRichEditorElement(el);
      if (nextStorage !== lastStorageRef.current) {
        lastStorageRef.current = nextStorage;
        onChange(nextStorage);
      }
      setStyleState(inspectEditorSelectionState(el));
    },
    [onChange, pushHistorySnapshot]
  );

  const runDomCommand = useCallback(
    (fn: (el: HTMLElement, range: Range) => void | boolean, opts?: { requireSelection?: boolean }) => {
      const el = editorRef.current;
      if (!el) return;
      const range = restoreDomRange();
      if (!range) return;

      if (opts?.requireSelection && range.collapsed) {
        setHintText('ظلّل النص أولاً لتطبيق التنسيق عليه');
        return;
      }

      const res = fn(el, range);
      if (res === false) return;
      saveCurrentDomRange();
      emitChangeFromDom(true);
    },
    [restoreDomRange, saveCurrentDomRange, emitChangeFromDom]
  );

  const handleEditorUndo = useCallback(() => {
    const el = editorRef.current;
    if (!el || historyIndexRef.current <= 0) return;
    historyIndexRef.current -= 1;
    const html = historyRef.current[historyIndexRef.current] ?? '';
    el.innerHTML = sanitizeRichHtml(html);
    hydrateEditorFigures(el);
    clearSelectedFigure();
    syncHistoryFlags();
    const nextStorage = serializeRichEditorElement(el);
    lastStorageRef.current = nextStorage;
    onChange(nextStorage);
    el.focus({ preventScroll: true });
    setStyleState(inspectEditorSelectionState(el));
  }, [onChange, syncHistoryFlags, hydrateEditorFigures, clearSelectedFigure]);

  const handleEditorRedo = useCallback(() => {
    const el = editorRef.current;
    if (!el || historyIndexRef.current >= historyRef.current.length - 1) return;
    historyIndexRef.current += 1;
    const html = historyRef.current[historyIndexRef.current] ?? '';
    el.innerHTML = sanitizeRichHtml(html);
    hydrateEditorFigures(el);
    clearSelectedFigure();
    syncHistoryFlags();
    const nextStorage = serializeRichEditorElement(el);
    lastStorageRef.current = nextStorage;
    onChange(nextStorage);
    el.focus({ preventScroll: true });
    setStyleState(inspectEditorSelectionState(el));
  }, [onChange, syncHistoryFlags, hydrateEditorFigures, clearSelectedFigure]);

  const handleProcessAndApplyImage = useCallback(
    async (file: File | Blob) => {
      const el = editorRef.current;
      if (!el) return;
      setImageBusy(true);
      try {
        const processed = await processInlineEditorImage(file);
        const replaceTarget = replaceTargetRef.current;
        replaceTargetRef.current = null;

        if (replaceTarget && el.contains(replaceTarget)) {
          const ok = updateImageFigure(replaceTarget, {
            dataUrl: processed.dataUrl,
            origId: processed.origId ?? null,
            naturalWidth: processed.width,
            naturalHeight: processed.height,
          });
          if (ok) {
            emitChangeFromDom(true);
            selectImageFigure(replaceTarget);
            setHintText('تم استبدال الصورة وحفظها بجودتها الأصلية');
          }
          setActivePanel(null);
          return;
        }

        const range = restoreDomRange();
        if (!range) return;
        const inserted = insertImageFigureAtSelection(el, {
          dataUrl: processed.dataUrl,
          origId: processed.origId,
          naturalWidth: processed.width,
          naturalHeight: processed.height,
          align: 'center',
          widthPercent: 75,
        });
        if (inserted) {
          emitChangeFromDom(true);
          selectImageFigure(inserted);
          setHintText(
            processed.storedOriginalInVault
              ? 'تم إدراج الصورة مع حفظ النسخة الأصلية كاملة الدقة'
              : 'تم إدراج الصورة بجودتها الأصلية داخل النص'
          );
        }
        setActivePanel(null);
      } catch (err) {
        replaceTargetRef.current = null;
        if (err instanceof InlineImageValidationError) {
          setHintText(err.message);
        } else {
          setHintText('تعذر إدراج الصورة. يرجى المحاولة بصورة أخرى (JPG / PNG / WEBP).');
        }
      } finally {
        setImageBusy(false);
      }
    },
    [emitChangeFromDom, restoreDomRange, selectImageFigure]
  );

  const handleImageFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) {
        void handleProcessAndApplyImage(file);
      } else {
        replaceTargetRef.current = null;
      }
    },
    [handleProcessAndApplyImage]
  );

  const handleTriggerImageSource = useCallback(
    (source: 'gallery' | 'camera' | 'file', isReplace: boolean) => {
      saveCurrentDomRange();
      replaceTargetRef.current = isReplace ? selectedFigureRef.current : null;
      setShowReplaceMenu(false);
      if (source === 'gallery') {
        galleryInputRef.current?.click();
      } else if (source === 'file') {
        fileInputRef.current?.click();
      } else {
        setCameraOpen(true);
      }
    },
    [saveCurrentDomRange]
  );

  const handleUpdateSelectedImage = useCallback(
    (
      updates: Partial<{
        align: InlineImageAlignment;
        widthPercent: number;
        caption: string;
      }>,
      recordHistory = true
    ) => {
      const fig = selectedFigureRef.current;
      const el = editorRef.current;
      if (!fig || !el || !el.contains(fig)) {
        clearSelectedFigure();
        return;
      }
      if (!updateImageFigure(fig, updates)) return;
      const meta = readImageFigureMeta(fig);
      setSelectedImageMeta({
        align: meta.align,
        widthPercent: meta.widthPercent,
        caption: updates.caption !== undefined ? updates.caption : meta.caption,
      });
      emitChangeFromDom(recordHistory);
    },
    [emitChangeFromDom, clearSelectedFigure]
  );

  const { requestDelete } = useConfirmDelete();

  const handleDeleteSelectedImage = useCallback(() => {
    const fig = selectedFigureRef.current;
    const el = editorRef.current;
    if (!fig || !el) return;
    const imgAlt = fig.querySelector('img')?.getAttribute('alt')?.trim() || 'صورة مضمنة داخل النص';
    void requestDelete({
      itemName: imgAlt,
      itemType: 'صورة داخل المحرر النصي',
      impactNote: 'يمكن التراجع عبر زر التراجع في شريط المحرر قبل حفظ التعديلات.',
      recoverable: true,
      onConfirm: () => {
        clearSelectedFigure();
        removeImageFigure(el, fig);
        emitChangeFromDom(true);
        setHintText('تم حذف الصورة');
      },
    });
  }, [clearSelectedFigure, emitChangeFromDom, requestDelete]);

  const openEditorFigureInLightbox = useCallback((targetFigure: HTMLElement | null) => {
    const el = editorRef.current;
    if (!el || !targetFigure || !el.contains(targetFigure)) return;
    const targetImg = targetFigure.querySelector('img');
    if (!targetImg) return;
    const allImgs = Array.from(el.querySelectorAll<HTMLImageElement>('figure[data-rt-img="1"] img'));
    const items: LightboxImageItem[] = [];
    let clickedIndex = 0;

    allImgs.forEach((imgEl) => {
      const src = imgEl.getAttribute('src') || '';
      const origImageId = imgEl.getAttribute('data-rt-orig-id')?.trim() || undefined;
      if (!src && !origImageId) return;
      if (imgEl === targetImg) {
        clickedIndex = items.length;
      }
      const fig = imgEl.closest('figure');
      const captionText = fig?.querySelector('figcaption')?.textContent?.trim() || undefined;
      const altText = imgEl.getAttribute('alt')?.trim() || undefined;
      const wAttr = parseInt(imgEl.getAttribute('data-rt-w') || '', 10);
      const hAttr = parseInt(imgEl.getAttribute('data-rt-h') || '', 10);
      items.push({
        id: origImageId || `editor-img-${items.length}`,
        src,
        origImageId,
        naturalWidth: Number.isFinite(wAttr) && wAttr > 0 ? wAttr : undefined,
        naturalHeight: Number.isFinite(hAttr) && hAttr > 0 ? hAttr : undefined,
        caption: captionText || altText,
      });
    });

    if (items.length > 0) {
      openInlineImagesLightbox(items, clickedIndex);
    }
  }, []);

  const handleToolbarSelectAll = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
      savedRangeRef.current = range.cloneRange();
      setStyleState(inspectEditorSelectionState(el));
    }
  }, []);

  const handleToolbarCopy = useCallback(
    async (cut = false) => {
      const el = editorRef.current;
      if (!el) return;
      const range = restoreDomRange();
      if (!range || range.collapsed) {
        setHintText(cut ? 'ظلّل النص أولاً للقص' : 'ظلّل النص أولاً للنسخ');
        return;
      }
      const selectedText = range.toString();
      const tempDiv = el.ownerDocument.createElement('div');
      tempDiv.appendChild(range.cloneContents());
      const selectedHtml = sanitizeRichHtml(tempDiv.innerHTML);
      internalClipboardRef.current = { text: selectedText, html: selectedHtml };

      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(selectedText);
        }
      } catch {
        // Fallback already stored in internalClipboardRef
      }

      if (cut) {
        range.deleteContents();
        saveCurrentDomRange();
        emitChangeFromDom(true);
        setHintText('تم القص');
      } else {
        setHintText('تم النسخ');
      }
    },
    [restoreDomRange, saveCurrentDomRange, emitChangeFromDom]
  );

  const handleToolbarPaste = useCallback(async () => {
    const el = editorRef.current;
    if (!el) return;
    const range = restoreDomRange();
    if (!range) return;

    let pastedText = '';
    try {
      if (navigator.clipboard?.readText) {
        pastedText = await navigator.clipboard.readText();
      }
    } catch {
      // Fallback to internal clipboard if clipboard read is restricted
    }

    if (pastedText) {
      range.deleteContents();
      const formattedPaste = formatEnglishMedicalText(pastedText);
      const textNode = el.ownerDocument.createTextNode(formattedPaste);
      range.insertNode(textNode);
      range.setStartAfter(textNode);
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      saveCurrentDomRange();
      emitChangeFromDom(true);
      setHintText('تم اللصق');
      return;
    }

    if (internalClipboardRef.current?.html) {
      range.deleteContents();
      const fragContainer = el.ownerDocument.createElement('div');
      fragContainer.innerHTML = sanitizeRichHtml(
        formatRichHtmlEnglishText(internalClipboardRef.current.html)
      );
      const frag = el.ownerDocument.createDocumentFragment();
      while (fragContainer.firstChild) frag.appendChild(fragContainer.firstChild);
      range.insertNode(frag);
      range.collapse(false);
      saveCurrentDomRange();
      emitChangeFromDom(true);
      setHintText('تم اللصق');
      return;
    }

    setHintText('استخدم لصق لوحة المفاتيح أو نسخاً من المحرر');
  }, [restoreDomRange, saveCurrentDomRange, emitChangeFromDom]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'b') {
        e.preventDefault();
        runDomCommand((root) => toggleInlineTagOnSelection(root, 'strong'));
      } else if (k === 'i') {
        e.preventDefault();
        runDomCommand((root) => toggleInlineTagOnSelection(root, 'em'));
      } else if (k === 'u') {
        e.preventDefault();
        runDomCommand((root) => toggleInlineTagOnSelection(root, 'u'));
      } else if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleEditorUndo();
      } else if ((k === 'y') || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleEditorRedo();
      }
    }
  };

  const handleNativePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const htmlData = e.clipboardData.getData('text/html');
    const plain = e.clipboardData.getData('text/plain');
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer)) return;

    range.deleteContents();
    if (htmlData && /<(?:strong|b|em|i|u|ul|ol|li|h[1-3]|p|table|a|figure|img)\b/i.test(htmlData)) {
      const safeHtml = formatRichHtmlEnglishText(sanitizeRichHtml(htmlData));
      const holder = el.ownerDocument.createElement('div');
      holder.innerHTML = safeHtml;
      hydrateEditorFigures(holder);
      const frag = el.ownerDocument.createDocumentFragment();
      while (holder.firstChild) frag.appendChild(holder.firstChild);
      range.insertNode(frag);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    } else if (plain) {
      const textNode = el.ownerDocument.createTextNode(formatEnglishMedicalText(plain));
      range.insertNode(textNode);
      range.setStartAfter(textNode);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    }

    emitChangeFromDom(true);
    saveCurrentDomRange();
  };

  const applyRichTextAutoCapAtCaret = useCallback((inputType?: string) => {
    if (inputType && inputType.startsWith('delete')) return;
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!range.collapsed) return;
    const container = range.startContainer;
    if (container.nodeType !== Node.TEXT_NODE || !el.contains(container)) return;

    const textNode = container as Text;
    const offset = range.startOffset;
    const res = formatEnglishAroundCursor(textNode.data, offset, inputType);
    if (!res.changed) return;

    textNode.data = res.value;
    const nextRange = el.ownerDocument.createRange();
    const clamped = Math.max(0, Math.min(res.cursorPos, textNode.data.length));
    nextRange.setStart(textNode, clamped);
    nextRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nextRange);
  }, []);

  const activeColorHex = useMemo(() => {
    const preset = RICH_TEXT_COLORS.find((c) => c.key === lastColor);
    return preset ? preset.swatchHex : lastColor || '#e11d48';
  }, [lastColor]);

  const activeHighlightHex = useMemo(() => {
    const preset = RICH_HIGHLIGHT_COLORS.find((h) => h.key === lastHighlight);
    return preset ? preset.swatchHex : lastHighlight || '#fde047';
  }, [lastHighlight]);

  const findCount = useMemo(() => {
    if (activePanel !== 'find' || !findQuery || !editorRef.current) return 0;
    return countMatchesInEditor(editorRef.current, findQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePanel, findQuery, value]);

  const showToolbar =
    toolbarMode === 'docked' ||
    focused ||
    activePanel !== null ||
    showMoreTools ||
    selectedImageMeta !== null ||
    cameraOpen ||
    imageBusy ||
    styleState.hasSelection;

  const minHeightPx = compact ? 40 : Math.max(68, rows * 24 + 14);

  const preventFocusLoss = {
    onPointerDown: (e: React.PointerEvent) => e.preventDefault(),
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
  };

  const btnBase =
    'h-7 min-w-[28px] px-1.5 rounded-md border text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors shrink-0 select-none';
  const btnInactive =
    'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800';
  const btnActive = 'bg-sky-600 text-white border-sky-600 shadow-xs';

  return (
    <div
      ref={wrapperRef}
      className={`rounded-xl border transition-colors relative ${
        focused
          ? 'border-sky-500 ring-2 ring-sky-500/20'
          : 'border-slate-300 dark:border-slate-700'
      } bg-white dark:bg-slate-950 ${className}`.trim()}
    >
      {showToolbar && (
        <div className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-900/95 rounded-t-xl">
          {/* Primary Word Bar (horizontally scrollable on narrow mobile without breaking selection) */}
          <div className="flex items-center gap-1 px-2 py-1.5 overflow-x-auto no-scrollbar">
            {/* Undo / Redo inside editor */}
            <button
              type="button"
              {...preventFocusLoss}
              disabled={!historyMeta.canUndo}
              onClick={handleEditorUndo}
              title="تراجع داخل الحقل (Ctrl+Z)"
              aria-label="تراجع داخل الحقل"
              className={`${btnBase} ${btnInactive} disabled:opacity-35`}
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              {...preventFocusLoss}
              disabled={!historyMeta.canRedo}
              onClick={handleEditorRedo}
              title="إعادة داخل الحقل (Ctrl+Y)"
              aria-label="إعادة داخل الحقل"
              className={`${btnBase} ${btnInactive} disabled:opacity-35`}
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5 shrink-0" />

            {/* Heading / Block style */}
            <select
              value={styleState.heading}
              onChange={(e) =>
                runDomCommand((root) =>
                  applyHeadingStyleToSelection(root, e.target.value as HeadingStyle)
                )
              }
              aria-label="نمط الفقرة والعناوين"
              title="نمط النص (فقرة / عنوان)"
              className="h-7 px-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-semibold text-slate-800 dark:text-slate-100 shrink-0 focus:outline-none"
            >
              <option value="p">نص عادي</option>
              <option value="h1">عنوان رئيسي</option>
              <option value="h2">عنوان فرعي</option>
              <option value="h3">عنوان صغير</option>
              <option value="blockquote">اقتباس</option>
            </select>

            {/* Font Family */}
            <select
              value={styleState.fontFamily || ''}
              onChange={(e) =>
                runDomCommand(
                  (root) => applyFontStyleToSelection(root, { fontFamily: e.target.value }),
                  { requireSelection: true }
                )
              }
              aria-label="نوع الخط"
              title="نوع الخط للنص المحدد"
              className="h-7 max-w-[105px] px-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-medium text-slate-800 dark:text-slate-100 shrink-0 focus:outline-none"
            >
              {FONT_FAMILY_OPTIONS.map((f) => (
                <option key={f.label} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>

            {/* Font Size A- / preset / A+ */}
            <div className="flex items-center shrink-0">
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() =>
                  runDomCommand(
                    (root) =>
                      applyFontStyleToSelection(root, {
                        fontSizePx: Math.max(10, (styleState.fontSizePx || 14) - 2),
                      }),
                    { requireSelection: true }
                  )
                }
                title="تصغير الخط"
                aria-label="تصغير الخط"
                className="h-7 px-1.5 rounded-r-md border border-l-0 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[10px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                A-
              </button>
              <select
                value={FONT_SIZE_PRESETS.includes(styleState.fontSizePx) ? styleState.fontSizePx : 14}
                onChange={(e) =>
                  runDomCommand(
                    (root) =>
                      applyFontStyleToSelection(root, { fontSizePx: Number(e.target.value) }),
                    { requireSelection: true }
                  )
                }
                aria-label="حجم الخط"
                title="حجم الخط بالبكسل"
                className="h-7 px-1 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-mono text-slate-800 dark:text-slate-100 focus:outline-none"
              >
                {FONT_SIZE_PRESETS.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() =>
                  runDomCommand(
                    (root) =>
                      applyFontStyleToSelection(root, {
                        fontSizePx: Math.min(32, (styleState.fontSizePx || 14) + 2),
                      }),
                    { requireSelection: true }
                  )
                }
                title="تكبير الخط"
                aria-label="تكبير الخط"
                className="h-7 px-1.5 rounded-l-md border border-r-0 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[10px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                A+
              </button>
            </div>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5 shrink-0" />

            {/* Bold / Italic / Underline / Strikethrough */}
            <button
              type="button"
              {...preventFocusLoss}
              onClick={() => runDomCommand((root) => toggleInlineTagOnSelection(root, 'strong'))}
              title="غامق Bold (Ctrl+B)"
              aria-label="غامق"
              aria-pressed={styleState.bold}
              className={`${btnBase} ${styleState.bold ? btnActive : btnInactive}`}
            >
              <Bold className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
            <button
              type="button"
              {...preventFocusLoss}
              onClick={() => runDomCommand((root) => toggleInlineTagOnSelection(root, 'em'))}
              title="مائل Italic (Ctrl+I)"
              aria-label="مائل"
              aria-pressed={styleState.italic}
              className={`${btnBase} ${styleState.italic ? btnActive : btnInactive}`}
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              {...preventFocusLoss}
              onClick={() => runDomCommand((root) => toggleInlineTagOnSelection(root, 'u'))}
              title="تسطير Underline (Ctrl+U)"
              aria-label="تسطير"
              aria-pressed={styleState.underline}
              className={`${btnBase} ${styleState.underline ? btnActive : btnInactive}`}
            >
              <Underline className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              {...preventFocusLoss}
              onClick={() => runDomCommand((root) => toggleInlineTagOnSelection(root, 's'))}
              title="يتوسطه خط Strikethrough"
              aria-label="يتوسطه خط"
              aria-pressed={styleState.strikethrough}
              className={`${btnBase} ${styleState.strikethrough ? btnActive : btnInactive}`}
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5 shrink-0" />

            {/* Highlight Split Button */}
            <div className="flex items-center shrink-0">
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() =>
                  runDomCommand((root) => applyHighlightToSelection(root, lastHighlight), {
                    requireSelection: true,
                  })
                }
                title="تظليل النص (Highlight)"
                aria-label="تظليل النص"
                className={`h-7 px-1.5 rounded-r-md border border-l-0 text-[11px] flex items-center gap-1 ${
                  styleState.highlightColor
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-slate-900 dark:text-amber-100'
                    : btnInactive
                }`}
              >
                <span className="flex flex-col items-center leading-none">
                  <Highlighter className="w-3.5 h-3.5" />
                  <span
                    className="w-3.5 h-1 rounded-xs mt-0.5 border border-black/15"
                    style={{ backgroundColor: activeHighlightHex }}
                  />
                </span>
              </button>
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => setActivePanel((p) => (p === 'highlight' ? null : 'highlight'))}
                title="قائمة ألوان التظليل"
                aria-label="قائمة ألوان التظليل"
                className="h-7 px-1 rounded-l-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronDown className="w-3 h-3" />
              </button>
            </div>

            {/* Text Color Split Button */}
            <div className="flex items-center shrink-0">
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() =>
                  runDomCommand((root) => applyTextColorToSelection(root, lastColor), {
                    requireSelection: true,
                  })
                }
                title="لون النص"
                aria-label="لون النص"
                className={`h-7 px-1.5 rounded-r-md border border-l-0 text-[11px] flex items-center gap-1 ${
                  styleState.textColor
                    ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700 text-slate-900 dark:text-sky-100'
                    : btnInactive
                }`}
              >
                <span className="flex flex-col items-center leading-none">
                  <Palette className="w-3.5 h-3.5" />
                  <span
                    className="w-3.5 h-1 rounded-xs mt-0.5"
                    style={{ backgroundColor: activeColorHex }}
                  />
                </span>
              </button>
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => setActivePanel((p) => (p === 'color' ? null : 'color'))}
                title="قائمة ألوان النص"
                aria-label="قائمة ألوان النص"
                className="h-7 px-1 rounded-l-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronDown className="w-3 h-3" />
              </button>
            </div>

            {/* Clear Formatting (keeps text!) */}
            <button
              type="button"
              {...preventFocusLoss}
              onClick={() => runDomCommand((root) => clearFormattingOnSelection(root))}
              title="مسح التنسيق مع إبقاء النص"
              aria-label="مسح التنسيق"
              className={`${btnBase} ${btnInactive} hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30`}
            >
              <RemoveFormatting className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5 shrink-0" />

            {/* Alignment */}
            {(
              [
                ['right', AlignRight, 'محاذاة لليمين'],
                ['center', AlignCenter, 'توسيط'],
                ['left', AlignLeft, 'محاذاة لليسار'],
                ['justify', AlignJustify, 'ضبط النص'],
              ] as Array<[TextAlignment, typeof AlignRight, string]>
            ).map(([alignKey, IconComp, title]) => (
              <button
                key={alignKey}
                type="button"
                {...preventFocusLoss}
                onClick={() => runDomCommand((root) => applyAlignmentToSelection(root, alignKey))}
                title={title}
                aria-label={title}
                aria-pressed={styleState.align === alignKey}
                className={`${btnBase} ${styleState.align === alignKey ? btnActive : btnInactive}`}
              >
                <IconComp className="w-3.5 h-3.5" />
              </button>
            ))}

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5 shrink-0" />

            {/* Lists + Indent/Outdent */}
            <button
              type="button"
              {...preventFocusLoss}
              onClick={() => runDomCommand((root) => toggleListOnSelection(root, 'ul'))}
              title="قائمة نقطية"
              aria-label="قائمة نقطية"
              aria-pressed={styleState.listType === 'ul'}
              className={`${btnBase} ${styleState.listType === 'ul' ? btnActive : btnInactive}`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              {...preventFocusLoss}
              onClick={() => runDomCommand((root) => toggleListOnSelection(root, 'ol'))}
              title="قائمة مرقمة"
              aria-label="قائمة مرقمة"
              aria-pressed={styleState.listType === 'ol'}
              className={`${btnBase} ${styleState.listType === 'ol' ? btnActive : btnInactive}`}
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              {...preventFocusLoss}
              onClick={() => runDomCommand((root) => applyIndentToSelection(root, 1))}
              title="زيادة المسافة البادئة / مستوى القائمة"
              aria-label="زيادة المسافة البادئة"
              className={`${btnBase} ${btnInactive}`}
            >
              <Indent className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              {...preventFocusLoss}
              onClick={() => runDomCommand((root) => applyIndentToSelection(root, -1))}
              title="إنقاص المسافة البادئة"
              aria-label="إنقاص المسافة البادئة"
              className={`${btnBase} ${btnInactive}`}
            >
              <Outdent className="w-3.5 h-3.5" />
            </button>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5 shrink-0" />

            {/* Insert Inline Image Button */}
            <button
              type="button"
              {...preventFocusLoss}
              onClick={() => {
                saveCurrentDomRange();
                setActivePanel((p) => (p === 'image' ? null : 'image'));
              }}
              title="إدراج صورة داخل النص (معرض، كاميرا، ملف)"
              aria-label="إدراج صورة"
              aria-expanded={activePanel === 'image'}
              className={`${btnBase} px-2 ${
                activePanel === 'image' || imageBusy ? btnActive : btnInactive
              }`}
            >
              {imageBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImagePlus className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              )}
              <span>صورة</span>
            </button>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5 shrink-0" />

            {/* More Word Tools Toggle */}
            <button
              type="button"
              {...preventFocusLoss}
              onClick={() => setShowMoreTools((v) => !v)}
              title="المزيد من أدوات Word (النسخ/اللصق، الجدول، الروابط، البحث والاستبدال، التباعد)"
              aria-expanded={showMoreTools}
              className={`${btnBase} px-2 ${showMoreTools ? btnActive : btnInactive}`}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
              <span>المزيد</span>
            </button>
          </div>

          {/* Secondary Word Ribbon (Clipboard, Direction, Line Spacing, Links, Tables, Find & Replace) */}
          {showMoreTools && (
            <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 border-t border-slate-200/70 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 text-[11px]">
              {/* Built-in Toolbar Clipboard (prevents mobile native popup blocking selection formatting!) */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  {...preventFocusLoss}
                  onClick={handleToolbarSelectAll}
                  className={`${btnBase} ${btnInactive} px-2`}
                  title="تحديد كل النص"
                >
                  تحديد الكل
                </button>
                <button
                  type="button"
                  {...preventFocusLoss}
                  onClick={() => void handleToolbarCopy(false)}
                  className={`${btnBase} ${btnInactive} px-2`}
                  title="نسخ المحدد"
                >
                  <ClipboardCopy className="w-3 h-3" />
                  <span>نسخ</span>
                </button>
                <button
                  type="button"
                  {...preventFocusLoss}
                  onClick={() => void handleToolbarCopy(true)}
                  className={`${btnBase} ${btnInactive} px-2`}
                  title="قص المحدد"
                >
                  <Scissors className="w-3 h-3" />
                  <span>قص</span>
                </button>
                <button
                  type="button"
                  {...preventFocusLoss}
                  onClick={() => void handleToolbarPaste()}
                  className={`${btnBase} ${btnInactive} px-2`}
                  title="لصق"
                >
                  <Clipboard className="w-3 h-3" />
                  <span>لصق</span>
                </button>
              </div>

              <span className="h-4 w-px bg-slate-300 dark:bg-slate-700" />

              {/* Subscript / Superscript (for chemical & dosing units e.g. mg/m²) */}
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => runDomCommand((root) => toggleInlineTagOnSelection(root, 'sub'))}
                title="منخفض (مثال: O₂)"
                className={`${btnBase} ${styleState.subscript ? btnActive : btnInactive}`}
              >
                <Subscript className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => runDomCommand((root) => toggleInlineTagOnSelection(root, 'sup'))}
                title="مرتفع (مثال: mg/m²)"
                className={`${btnBase} ${styleState.superscript ? btnActive : btnInactive}`}
              >
                <Superscript className="w-3.5 h-3.5" />
              </button>

              {/* RTL / LTR Block Direction */}
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => runDomCommand((root) => applyDirectionToSelection(root, 'rtl'))}
                className={`${btnBase} ${styleState.dir === 'rtl' ? btnActive : btnInactive} px-2`}
                title="اتجاه من اليمين لليسار (RTL)"
              >
                RTL
              </button>
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => runDomCommand((root) => applyDirectionToSelection(root, 'ltr'))}
                className={`${btnBase} ${styleState.dir === 'ltr' ? btnActive : btnInactive} px-2`}
                title="اتجاه من اليسار لليمين (LTR)"
              >
                LTR
              </button>

              {/* Line & Paragraph Spacing */}
              <select
                value={styleState.lineHeight || 'normal'}
                onChange={(e) =>
                  runDomCommand((root) => applyLineSpacingToSelection(root, e.target.value))
                }
                aria-label="تباعد الأسطر"
                title="تباعد الأسطر"
                className="h-7 px-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="normal">تباعد الأسطر: افتراضي</option>
                <option value="1.15">1.15</option>
                <option value="1.5">1.5</option>
                <option value="1.8">1.8</option>
                <option value="2">2.0</option>
              </select>

              <select
                defaultValue="normal"
                onChange={(e) =>
                  runDomCommand((root) =>
                    applyParagraphSpacing(root, e.target.value as 'compact' | 'normal' | 'spacious')
                  )
                }
                aria-label="تباعد الفقرات"
                title="تباعد الفقرات قبل وبعد"
                className="h-7 px-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="normal">مسافة الفقرة: عادي</option>
                <option value="compact">فقرة مضغوطة</option>
                <option value="spacious">فقرة واسعة</option>
              </select>

              <span className="h-4 w-px bg-slate-300 dark:bg-slate-700" />

              {/* Link & Table & Find/Replace */}
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => {
                  saveCurrentDomRange();
                  const selText = savedRangeRef.current?.toString() || '';
                  if (selText) setLinkLabel(selText);
                  setActivePanel((p) => (p === 'link' ? null : 'link'));
                }}
                className={`${btnBase} ${activePanel === 'link' ? btnActive : btnInactive} px-2`}
                title="إدراج رابط آمن"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>رابط</span>
              </button>

              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => {
                  saveCurrentDomRange();
                  setActivePanel((p) => (p === 'table' ? null : 'table'));
                }}
                className={`${btnBase} ${activePanel === 'table' || styleState.inTable ? btnActive : btnInactive} px-2`}
                title="إدراج وتعديل جدول"
              >
                <Table className="w-3.5 h-3.5" />
                <span>جدول</span>
              </button>

              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => setActivePanel((p) => (p === 'find' ? null : 'find'))}
                className={`${btnBase} ${activePanel === 'find' ? btnActive : btnInactive} px-2`}
                title="بحث واستبدال داخل النص"
              >
                <Search className="w-3.5 h-3.5" />
                <span>بحث/استبدال</span>
              </button>

              {/* Contextual Quick Table Actions when inside a table */}
              {styleState.inTable && (
                <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800">
                  <button
                    type="button"
                    {...preventFocusLoss}
                    onClick={() => runDomCommand((root) => modifyCurrentTable(root, 'addRow'))}
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900"
                  >
                    + صف
                  </button>
                  <button
                    type="button"
                    {...preventFocusLoss}
                    onClick={() => runDomCommand((root) => modifyCurrentTable(root, 'addCol'))}
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900"
                  >
                    + عمود
                  </button>
                  <button
                    type="button"
                    {...preventFocusLoss}
                    onClick={() => runDomCommand((root) => modifyCurrentTable(root, 'delRow'))}
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900"
                  >
                    - صف
                  </button>
                  <button
                    type="button"
                    {...preventFocusLoss}
                    onClick={() => runDomCommand((root) => modifyCurrentTable(root, 'delCol'))}
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900"
                  >
                    - عمود
                  </button>
                  <button
                    type="button"
                    {...preventFocusLoss}
                    onClick={() => runDomCommand((root) => modifyCurrentTable(root, 'delTable'))}
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900"
                  >
                    حذف الجدول
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Popovers Rendered Directly Below Bar (Never Clipped by Overflow-X) */}
          {activePanel === 'highlight' && (
            <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                لون التظليل:
              </span>
              {RICH_HIGHLIGHT_COLORS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  {...preventFocusLoss}
                  onClick={() => {
                    setLastHighlight(item.key);
                    runDomCommand((root) => applyHighlightToSelection(root, item.key), {
                      requireSelection: true,
                    });
                    setActivePanel(null);
                  }}
                  title={item.label}
                  className={`w-6 h-6 rounded-md border transition-transform hover:scale-105 ${
                    styleState.highlightColor === item.key
                      ? 'ring-2 ring-sky-500 border-slate-900 dark:border-white'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                  style={{ backgroundColor: item.swatchHex }}
                />
              ))}
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => {
                  runDomCommand((root) => applyHighlightToSelection(root, undefined), {
                    requireSelection: true,
                  });
                  setActivePanel(null);
                }}
                className="px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200"
              >
                إزالة التظليل
              </button>
            </div>
          )}

          {activePanel === 'color' && (
            <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                لون الخط:
              </span>
              {RICH_TEXT_COLORS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  {...preventFocusLoss}
                  onClick={() => {
                    setLastColor(item.key);
                    runDomCommand((root) => applyTextColorToSelection(root, item.key), {
                      requireSelection: true,
                    });
                    setActivePanel(null);
                  }}
                  title={item.label}
                  className={`w-6 h-6 rounded-md border transition-transform hover:scale-105 ${
                    styleState.textColor === item.key
                      ? 'ring-2 ring-sky-500 border-slate-900 dark:border-white'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                  style={{ backgroundColor: item.swatchHex }}
                />
              ))}
              <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
              {CUSTOM_HEX_COLORS.slice(0, 2).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  {...preventFocusLoss}
                  onClick={() => {
                    setLastColor(hex);
                    runDomCommand((root) => applyTextColorToSelection(root, hex), {
                      requireSelection: true,
                    });
                    setActivePanel(null);
                  }}
                  title={hex}
                  className="w-6 h-6 rounded-md border border-slate-300 dark:border-slate-600"
                  style={{ backgroundColor: hex }}
                />
              ))}
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => {
                  runDomCommand((root) => applyTextColorToSelection(root, undefined), {
                    requireSelection: true,
                  });
                  setActivePanel(null);
                }}
                className="px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200"
              >
                اللون الافتراضي
              </button>
            </div>
          )}

          {activePanel === 'link' && (
            <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-2">
              <input
                type="url"
                dir="ltr"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://example.com"
                className="flex-1 min-w-[160px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
              />
              <input
                type="text"
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
                placeholder="نص الرابط (اختياري)"
                className="w-40 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => {
                  let applied = false;
                  runDomCommand((root) => {
                    applied = insertSafeLinkAtSelection(root, linkUrl, linkLabel);
                    return applied;
                  });
                  if (!applied) {
                    setHintText('أدخل رابطاً يبدأ بـ https:// أو http://');
                  } else {
                    setLinkUrl('https://');
                    setLinkLabel('');
                    setActivePanel(null);
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
              >
                <Check className="w-3.5 h-3.5" />
                <span>إدراج</span>
              </button>
              <button
                type="button"
                onClick={() => setActivePanel(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activePanel === 'table' && (
            <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-slate-700 dark:text-slate-200">إدراج جدول جديد:</span>
              <label className="inline-flex items-center gap-1">
                <span>الصفوف:</span>
                <input
                  type="number"
                  min={2}
                  max={12}
                  value={tableRows}
                  onChange={(e) => setTableRows(Math.max(2, Math.min(12, Number(e.target.value) || 2)))}
                  className="w-12 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center"
                />
              </label>
              <label className="inline-flex items-center gap-1">
                <span>الأعمدة:</span>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={tableCols}
                  onChange={(e) => setTableCols(Math.max(1, Math.min(8, Number(e.target.value) || 2)))}
                  className="w-12 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center"
                />
              </label>
              <button
                type="button"
                {...preventFocusLoss}
                onClick={() => {
                  runDomCommand((root) => insertTableAtSelection(root, tableRows, tableCols));
                  setActivePanel(null);
                }}
                className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold"
              >
                إدراج الجدول
              </button>
              <button
                type="button"
                onClick={() => setActivePanel(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activePanel === 'find' && (
            <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-2 text-xs">
              <input
                type="text"
                data-no-autocap="true"
                value={findQuery}
                onChange={(e) => setFindQuery(e.target.value)}
                placeholder="بحث عن نص..."
                className="w-36 sm:w-44 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
              />
              <input
                type="text"
                data-no-autocap="true"
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                placeholder="استبدال بـ..."
                className="w-36 sm:w-44 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
              />
              {findQuery && (
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {findCount} تطابق
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  const el = editorRef.current;
                  if (!el || !findQuery) return;
                  const replaced = findAndReplaceInEditor(el, findQuery, replaceText, false);
                  if (replaced > 0) emitChangeFromDom(true);
                  setHintText(replaced > 0 ? 'تم استبدال أول تطابق' : 'لا يوجد تطابق');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-semibold"
              >
                <Replace className="w-3.5 h-3.5" />
                <span>استبدال التالي</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const el = editorRef.current;
                  if (!el || !findQuery) return;
                  const replaced = findAndReplaceInEditor(el, findQuery, replaceText, true);
                  if (replaced > 0) emitChangeFromDom(true);
                  setHintText(replaced > 0 ? `تم استبدال ${replaced} موضع` : 'لا يوجد تطابق');
                }}
                className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold"
              >
                استبدال الكل
              </button>
              <button
                type="button"
                onClick={() => setActivePanel(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activePanel === 'image' && (
            <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                  <ImagePlus className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>إدراج صورة في موضع المؤشر</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActivePanel(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={imageBusy}
                  onClick={() => handleTriggerImageSource('gallery', false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-sky-500 text-slate-800 dark:text-slate-100 font-semibold disabled:opacity-50"
                >
                  <Images className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>من المعرض</span>
                </button>
                <button
                  type="button"
                  disabled={imageBusy}
                  onClick={() => handleTriggerImageSource('camera', false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-emerald-500 text-slate-800 dark:text-slate-100 font-semibold disabled:opacity-50"
                >
                  <Camera className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>التقاط بالكاميرا</span>
                </button>
                <button
                  type="button"
                  disabled={imageBusy}
                  onClick={() => handleTriggerImageSource('file', false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-indigo-500 text-slate-800 dark:text-slate-100 font-semibold disabled:opacity-50"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>من ملف على الجهاز</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                {imageBusy ? (
                  <span className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300 font-semibold">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري تجهيز الصورة وحفظها محلياً...</span>
                  </span>
                ) : (
                  <span>الصيغ المدعومة: JPG · PNG · WEBP — تُحفظ الصورة دائماً داخل النص محلياً دون رفع خارجي.</span>
                )}
              </div>
            </div>
          )}

          {/* Contextual Controls for Selected Inline Image */}
          {selectedImageMeta && (
            <div className="p-2.5 border-t border-sky-200/80 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/35 space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-sky-900 dark:text-sky-200 text-[11px] ml-1">
                  تحكم بالصورة:
                </span>

                {/* Alignment */}
                <div className="flex items-center gap-0.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5">
                  {(
                    [
                      ['right', AlignRight, 'محاذاة لليمين'],
                      ['center', AlignCenter, 'توسيط'],
                      ['left', AlignLeft, 'محاذاة لليسار'],
                    ] as Array<[InlineImageAlignment, typeof AlignRight, string]>
                  ).map(([alignKey, IconComp, label]) => (
                    <button
                      key={alignKey}
                      type="button"
                      onClick={() => handleUpdateSelectedImage({ align: alignKey }, true)}
                      title={label}
                      aria-label={label}
                      aria-pressed={selectedImageMeta.align === alignKey}
                      className={`p-1 rounded-md transition-colors ${
                        selectedImageMeta.align === alignKey
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <IconComp className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>

                {/* Size presets */}
                <div className="flex items-center gap-0.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5">
                  {[25, 50, 75, 100].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => handleUpdateSelectedImage({ widthPercent: pct }, true)}
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold transition-colors ${
                        selectedImageMeta.widthPercent === pct
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>

                {/* Smooth Resize Slider */}
                <label className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-700 dark:text-slate-200">
                  <input
                    type="range"
                    min={20}
                    max={100}
                    step={5}
                    value={selectedImageMeta.widthPercent}
                    onChange={(e) =>
                      handleUpdateSelectedImage({ widthPercent: Number(e.target.value) }, false)
                    }
                    onMouseUp={(e) =>
                      handleUpdateSelectedImage(
                        { widthPercent: Number((e.target as HTMLInputElement).value) },
                        true
                      )
                    }
                    onTouchEnd={(e) =>
                      handleUpdateSelectedImage(
                        { widthPercent: Number((e.target as HTMLInputElement).value) },
                        true
                      )
                    }
                    aria-label="حجم الصورة بالنسبة المئوية"
                    className="w-16 sm:w-20 accent-sky-600"
                  />
                  <span>{selectedImageMeta.widthPercent}%</span>
                </label>

                {/* Before / After writable lines */}
                <button
                  type="button"
                  onClick={() => {
                    const el = editorRef.current;
                    const fig = selectedFigureRef.current;
                    if (!el || !fig) return;
                    insertWritableParagraphAroundFigure(el, fig, 'before');
                    clearSelectedFigure();
                    emitChangeFromDom(true);
                  }}
                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[10px] font-semibold text-slate-700 dark:text-slate-200"
                  title="إضافة سطر للكتابة قبل الصورة"
                >
                  + سطر قبل
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const el = editorRef.current;
                    const fig = selectedFigureRef.current;
                    if (!el || !fig) return;
                    insertWritableParagraphAroundFigure(el, fig, 'after');
                    clearSelectedFigure();
                    emitChangeFromDom(true);
                  }}
                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[10px] font-semibold text-slate-700 dark:text-slate-200"
                  title="إضافة سطر للكتابة بعد الصورة"
                >
                  + سطر بعد
                </button>

                {/* Zoom / Lightbox Preview */}
                <button
                  type="button"
                  onClick={() => openEditorFigureInLightbox(selectedFigureRef.current)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 hover:bg-sky-100 dark:hover:bg-sky-900/40 text-[11px] font-semibold text-sky-700 dark:text-sky-300"
                  title="تكبير الصورة وعرضها بكامل الشاشة"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>تكبير</span>
                </button>

                {/* Replace Image */}
                <button
                  type="button"
                  disabled={imageBusy}
                  onClick={() => setShowReplaceMenu((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 hover:bg-sky-100 dark:hover:bg-sky-900/40 text-[11px] font-semibold text-sky-700 dark:text-sky-300"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>استبدال</span>
                </button>

                {/* Delete Image */}
                <button
                  type="button"
                  onClick={handleDeleteSelectedImage}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] font-semibold text-rose-600 dark:text-rose-400"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>حذف</span>
                </button>

                <button
                  type="button"
                  onClick={clearSelectedFigure}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 mr-auto"
                  aria-label="إغلاق أدوات الصورة"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {showReplaceMenu && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-sky-200/60 dark:border-sky-800/60">
                  <span className="text-[11px] text-slate-600 dark:text-slate-300 font-semibold">
                    استبدال الصورة عبر:
                  </span>
                  <button
                    type="button"
                    onClick={() => handleTriggerImageSource('gallery', true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                  >
                    <Images className="w-3 h-3 text-sky-600" />
                    <span>المعرض</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTriggerImageSource('camera', true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                  >
                    <Camera className="w-3 h-3 text-emerald-600" />
                    <span>الكاميرا</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTriggerImageSource('file', true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                  >
                    <FolderOpen className="w-3 h-3 text-indigo-600" />
                    <span>ملف</span>
                  </button>
                </div>
              )}

              {/* Caption / Description Input */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  data-no-autocap="true"
                  value={selectedImageMeta.caption}
                  onChange={(e) => handleUpdateSelectedImage({ caption: e.target.value }, false)}
                  onBlur={() => emitChangeFromDom(true)}
                  placeholder="أضف وصفاً أو تعليقاً يظهر أسفل الصورة (اختياري)..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>
          )}

          {hintText && (
            <div className="px-3 py-1 border-t border-amber-200/70 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
              {hintText}
            </div>
          )}
        </div>
      )}

      <div className="relative">
        {!showToolbar && toolbarMode === 'auto' && (
          <button
            type="button"
            onClick={() => {
              setFocused(true);
              editorRef.current?.focus();
            }}
            title="إظهار شريط أدوات Word للتنسيق"
            aria-label="إظهار أدوات التنسيق"
            className="absolute left-2 top-1.5 z-10 px-1.5 py-0.5 rounded text-[11px] font-bold text-slate-400 hover:text-sky-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Aa · B 🎨
          </button>
        )}

        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline={!compact}
          aria-label={ariaLabel || placeholder}
          dir={dir}
          data-placeholder={placeholder || ''}
          onFocus={() => {
            setFocused(true);
            saveCurrentDomRange();
          }}
          onBlur={() => {
            setFocused(false);
            if (!isComposingRef.current) {
              emitChangeFromDom(true);
            }
          }}
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false;
            applyRichTextAutoCapAtCaret('insertCompositionText');
            emitChangeFromDom(true);
            saveCurrentDomRange();
          }}
          onInput={(e) => {
            if (!isComposingRef.current) {
              const nativeEvt = e.nativeEvent as InputEvent | undefined;
              applyRichTextAutoCapAtCaret(nativeEvt?.inputType);
              emitChangeFromDom(false);
            }
          }}
          onKeyUp={saveCurrentDomRange}
          onMouseUp={saveCurrentDomRange}
          onClick={(e) => {
            const target = e.target as HTMLElement | null;
            const fig = target?.closest('figure[data-rt-img="1"]') as HTMLElement | null;
            if (fig && editorRef.current?.contains(fig)) {
              selectImageFigure(fig);
              return;
            }
            if (selectedImageMeta) {
              clearSelectedFigure();
            }
          }}
          onDoubleClick={(e) => {
            const target = e.target as HTMLElement | null;
            const fig = target?.closest('figure[data-rt-img="1"]') as HTMLElement | null;
            if (fig && editorRef.current?.contains(fig)) {
              e.preventDefault();
              openEditorFigureInLightbox(fig);
            }
          }}
          onTouchEnd={() => {
            window.setTimeout(saveCurrentDomRange, 60);
          }}
          onKeyDown={handleKeyDown}
          onPaste={handleNativePaste}
          style={{ minHeight: `${minHeightPx}px` }}
          className={`rt-editor-surface w-full px-3.5 ${
            compact ? 'py-2 text-xs' : 'py-2.5 text-sm'
          } text-slate-900 dark:text-white leading-relaxed whitespace-pre-wrap break-words focus:outline-none ${
            !showToolbar && toolbarMode === 'auto' ? 'pl-16' : ''
          } ${editorClassName}`.trim()}
        />
      </div>

      {/* Hidden inputs for Gallery and Device File selection (strict JPG/PNG/WEBP) */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleImageFileInput}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        onChange={handleImageFileInput}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      {/* Reusable Camera Capture Modal (auto-isolation off so inline photos stay natural) */}
      <CameraCaptureModal
        open={cameraOpen}
        defaultAutoIsolate={false}
        onClose={() => {
          setCameraOpen(false);
        }}
        onCapture={(blob) => {
          void handleProcessAndApplyImage(blob);
        }}
      />
    </div>
  );
};
