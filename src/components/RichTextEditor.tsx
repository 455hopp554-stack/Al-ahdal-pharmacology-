import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  ChevronDown,
  Clipboard,
  ClipboardCopy,
  Highlighter,
  Indent,
  Italic,
  Link2,
  List,
  ListOrdered,
  MoreHorizontal,
  Outdent,
  Palette,
  Redo2,
  RemoveFormatting,
  Replace,
  Scissors,
  Search,
  Strikethrough,
  Subscript,
  Superscript,
  Table,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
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
  insertSafeLinkAtSelection,
  insertTableAtSelection,
  inspectEditorSelectionState,
  modifyCurrentTable,
  toggleInlineTagOnSelection,
  toggleListOnSelection,
  type ActiveEditorState,
  type HeadingStyle,
  type TextAlignment,
} from '../utils/richEditorCommands';
import {
  formatEnglishAroundCursor,
  formatEnglishMedicalText,
  formatRichHtmlEnglishText,
} from '../utils/englishAutoCap';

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

type ActivePanel = 'color' | 'highlight' | 'link' | 'table' | 'find' | null;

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
    pushHistorySnapshot(html);
  }, [value, pushHistorySnapshot]);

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

  // Close popovers when clicking outside editor wrapper
  useEffect(() => {
    if (!activePanel) return;
    const onPointerDownOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (wrapperRef.current && target && !wrapperRef.current.contains(target)) {
        setActivePanel(null);
      }
    };
    document.addEventListener('mousedown', onPointerDownOutside);
    document.addEventListener('touchstart', onPointerDownOutside);
    return () => {
      document.removeEventListener('mousedown', onPointerDownOutside);
      document.removeEventListener('touchstart', onPointerDownOutside);
    };
  }, [activePanel]);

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
    syncHistoryFlags();
    const nextStorage = serializeRichEditorElement(el);
    lastStorageRef.current = nextStorage;
    onChange(nextStorage);
    el.focus({ preventScroll: true });
    setStyleState(inspectEditorSelectionState(el));
  }, [onChange, syncHistoryFlags]);

  const handleEditorRedo = useCallback(() => {
    const el = editorRef.current;
    if (!el || historyIndexRef.current >= historyRef.current.length - 1) return;
    historyIndexRef.current += 1;
    const html = historyRef.current[historyIndexRef.current] ?? '';
    el.innerHTML = sanitizeRichHtml(html);
    syncHistoryFlags();
    const nextStorage = serializeRichEditorElement(el);
    lastStorageRef.current = nextStorage;
    onChange(nextStorage);
    el.focus({ preventScroll: true });
    setStyleState(inspectEditorSelectionState(el));
  }, [onChange, syncHistoryFlags]);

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
    if (htmlData && /<(?:strong|b|em|i|u|ul|ol|li|h[1-3]|p|table|a)\b/i.test(htmlData)) {
      const safeHtml = formatRichHtmlEnglishText(sanitizeRichHtml(htmlData));
      const holder = el.ownerDocument.createElement('div');
      holder.innerHTML = safeHtml;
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
    </div>
  );
};
