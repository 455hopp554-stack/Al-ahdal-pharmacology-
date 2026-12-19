import { isRichHighlightKey, isRichTextColorKey, type RichHighlightKey, type RichTextColorKey } from './richText';
import { isSafeInlineImageDataUrl, sanitizeSafeHttpHref } from './richHtmlSanitizer';
import { isValidRichImageOrigId } from './richImageVault';

export type InlineImageAlignment = 'right' | 'center' | 'left';

export type TextAlignment = 'right' | 'center' | 'left' | 'justify';
export type TextDirection = 'rtl' | 'ltr';
export type HeadingStyle = 'p' | 'h1' | 'h2' | 'h3' | 'blockquote';

export interface ActiveEditorState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  subscript: boolean;
  superscript: boolean;
  textColor?: RichTextColorKey | string;
  highlightColor?: RichHighlightKey | string;
  fontFamily?: string;
  fontSizePx: number;
  align?: TextAlignment;
  dir?: TextDirection;
  heading: HeadingStyle;
  listType: 'ul' | 'ol' | null;
  lineHeight?: string;
  inTable: boolean;
  hasSelection: boolean;
  hasAnyFormat: boolean;
}

const BLOCK_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DIV', 'LI', 'BLOCKQUOTE', 'FIGURE']);

export const FONT_FAMILY_OPTIONS = [
  { value: '', label: 'الافتراضي (IBM Plex)' },
  { value: 'Cairo, sans-serif', label: 'Cairo' },
  { value: 'Tajawal, sans-serif', label: 'Tajawal' },
  { value: 'Arial, sans-serif', label: 'Arial' },
  { value: 'Tahoma, sans-serif', label: 'Tahoma' },
  { value: '"Times New Roman", serif', label: 'Times New Roman' },
  { value: '"Courier New", monospace', label: 'Courier New' },
];

export const FONT_SIZE_PRESETS = [12, 13, 14, 16, 18, 20, 24];

export const CUSTOM_HEX_COLORS = [
  '#0f172a',
  '#475569',
  '#be123c',
  '#0369a1',
  '#047857',
  '#b45309',
  '#7e22ce',
  '#0f766e',
];

function findEnclosingTag(node: Node | null, root: HTMLElement, tags: Set<string>): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== root) {
    if (cur.nodeType === Node.ELEMENT_NODE && tags.has((cur as HTMLElement).tagName)) {
      return cur as HTMLElement;
    }
    cur = cur.parentNode;
  }
  return null;
}

export function inspectEditorSelectionState(root: HTMLElement): ActiveEditorState {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  const fallback: ActiveEditorState = {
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

  if (!sel || sel.rangeCount === 0) return fallback;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return fallback;

  let cur: Node | null = range.startContainer;
  if (cur.nodeType === Node.TEXT_NODE) cur = cur.parentElement;

  const state: ActiveEditorState = {
    ...fallback,
    hasSelection: !range.collapsed,
  };

  let node: HTMLElement | null = cur instanceof HTMLElement ? cur : null;
  while (node && node !== root) {
    const tag = node.tagName;
    if (tag === 'B' || tag === 'STRONG' || node.getAttribute('data-rt-b') === '1') {
      state.bold = true;
      state.hasAnyFormat = true;
    }
    if (tag === 'I' || tag === 'EM') {
      state.italic = true;
      state.hasAnyFormat = true;
    }
    if (tag === 'U') {
      state.underline = true;
      state.hasAnyFormat = true;
    }
    if (tag === 'S' || tag === 'STRIKE') {
      state.strikethrough = true;
      state.hasAnyFormat = true;
    }
    if (tag === 'SUB') {
      state.subscript = true;
      state.hasAnyFormat = true;
    }
    if (tag === 'SUP') {
      state.superscript = true;
      state.hasAnyFormat = true;
    }
    const rtC = node.getAttribute('data-rt-c');
    if (rtC && !state.textColor) {
      state.textColor = rtC;
      state.hasAnyFormat = true;
    } else if (node.style.color && !state.textColor) {
      state.textColor = node.style.color;
      state.hasAnyFormat = true;
    }
    const rtH = node.getAttribute('data-rt-h');
    if (rtH && !state.highlightColor) {
      state.highlightColor = rtH;
      state.hasAnyFormat = true;
    } else if (node.style.backgroundColor && !state.highlightColor) {
      state.highlightColor = node.style.backgroundColor;
      state.hasAnyFormat = true;
    }
    if (node.style.fontFamily && !state.fontFamily) {
      state.fontFamily = node.style.fontFamily;
      state.hasAnyFormat = true;
    }
    if (node.style.fontSize && state.fontSizePx === 14) {
      const px = parseInt(node.style.fontSize, 10);
      if (Number.isFinite(px) && px >= 10 && px <= 40) {
        state.fontSizePx = px;
        state.hasAnyFormat = true;
      }
    }
    if (node.style.textAlign && !state.align) {
      const al = node.style.textAlign as TextAlignment;
      if (al === 'right' || al === 'center' || al === 'left' || al === 'justify') {
        state.align = al;
        state.hasAnyFormat = true;
      }
    }
    if (node.style.lineHeight && !state.lineHeight) {
      state.lineHeight = node.style.lineHeight;
    }
    const dirAttr = node.getAttribute('dir');
    if ((dirAttr === 'rtl' || dirAttr === 'ltr') && !state.dir) {
      state.dir = dirAttr;
    }
    if ((tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'BLOCKQUOTE') && state.heading === 'p') {
      state.heading = tag.toLowerCase() as HeadingStyle;
      state.hasAnyFormat = true;
    }
    if ((tag === 'UL' || tag === 'OL') && !state.listType) {
      state.listType = tag.toLowerCase() as 'ul' | 'ol';
      state.hasAnyFormat = true;
    }
    if (tag === 'TD' || tag === 'TH' || tag === 'TABLE') {
      state.inTable = true;
    }
    node = node.parentElement;
  }

  return state;
}

/**
 * Ensures plain root text/br children inside selected range are wrapped in <p> blocks
 * so block-level operations (alignment, heading, spacing, indent) never alter the whole editor accidentally.
 */
function ensureSelectedBlocks(root: HTMLElement, range: Range): HTMLElement[] {
  const doc = root.ownerDocument;
  if (root.childNodes.length === 0) {
    const p = doc.createElement('p');
    p.appendChild(doc.createElement('br'));
    root.appendChild(p);
    return [p];
  }

  // Wrap any top-level inline/text sequences directly under root into <p> tags
  const rootChildren = Array.from(root.childNodes);
  let hasDirectInline = rootChildren.some(
    (n) => n.nodeType === Node.TEXT_NODE || (n.nodeType === Node.ELEMENT_NODE && !BLOCK_TAGS.has((n as HTMLElement).tagName) && (n as HTMLElement).tagName !== 'UL' && (n as HTMLElement).tagName !== 'OL' && (n as HTMLElement).tagName !== 'TABLE')
  );

  if (hasDirectInline) {
    let currentP: HTMLParagraphElement | null = null;
    for (const child of rootChildren) {
      if (
        child.nodeType === Node.ELEMENT_NODE &&
        (BLOCK_TAGS.has((child as HTMLElement).tagName) ||
          (child as HTMLElement).tagName === 'UL' ||
          (child as HTMLElement).tagName === 'OL' ||
          (child as HTMLElement).tagName === 'TABLE')
      ) {
        currentP = null;
        continue;
      }
      if (child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).tagName === 'BR') {
        if (!currentP) {
          currentP = doc.createElement('p');
          currentP.appendChild(doc.createElement('br'));
          root.insertBefore(currentP, child);
        }
        root.removeChild(child);
        currentP = null;
        continue;
      }
      if (!currentP) {
        currentP = doc.createElement('p');
        root.insertBefore(currentP, child);
      }
      currentP.appendChild(child);
    }
  }

  const blocks: HTMLElement[] = [];
  const allBlocks = Array.from(root.querySelectorAll('p, h1, h2, h3, li, blockquote, div'));
  for (const b of allBlocks) {
    if (!(b instanceof HTMLElement)) continue;
    if (b === root) continue;
    if (b.closest('figure[data-rt-img="1"]')) continue;
    if (range.intersectsNode(b)) {
      // Skip wrapper divs that contain child blocks
      if (b.tagName === 'DIV' && b.querySelector('p, h1, h2, h3, li, blockquote, figure')) continue;
      blocks.push(b);
    }
  }

  if (blocks.length === 0) {
    const closest = findEnclosingTag(range.startContainer, root, BLOCK_TAGS);
    if (closest) return [closest];
  }
  return blocks;
}

export function wrapSelectionWithSpan(
  root: HTMLElement,
  range: Range,
  configure: (span: HTMLSpanElement) => void
): Range | null {
  if (range.collapsed) return null;
  const doc = root.ownerDocument;
  const span = doc.createElement('span');
  configure(span);
  try {
    const contents = range.extractContents();
    span.appendChild(contents);
    range.insertNode(span);
    const nextRange = doc.createRange();
    nextRange.selectNodeContents(span);
    return nextRange;
  } catch {
    return null;
  }
}

export function toggleInlineTagOnSelection(
  root: HTMLElement,
  tagName: 'strong' | 'em' | 'u' | 's' | 'sub' | 'sup'
): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  if (typeof document.execCommand === 'function') {
    const cmdMap: Record<string, string> = {
      strong: 'bold',
      em: 'italic',
      u: 'underline',
      s: 'strikeThrough',
      sub: 'subscript',
      sup: 'superscript',
    };
    const cmd = cmdMap[tagName];
    if (cmd) {
      document.execCommand(cmd, false);
      return;
    }
  }

  if (!range.collapsed) {
    const el = root.ownerDocument.createElement(tagName);
    el.appendChild(range.extractContents());
    range.insertNode(el);
    sel.removeAllRanges();
    const r = root.ownerDocument.createRange();
    r.selectNodeContents(el);
    sel.addRange(r);
  }
}

export function applyTextColorToSelection(root: HTMLElement, colorKeyOrHex?: string): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || range.collapsed) return;

  const span = root.ownerDocument.createElement('span');
  if (colorKeyOrHex) {
    if (isRichTextColorKey(colorKeyOrHex)) {
      span.setAttribute('data-rt-c', colorKeyOrHex);
    } else {
      span.style.color = colorKeyOrHex;
    }
  }

  const fragment = range.extractContents();
  // Clean conflicting color attrs on children
  const innerColored = fragment.querySelectorAll('[data-rt-c], span[style*="color"]');
  innerColored.forEach((node) => {
    node.removeAttribute('data-rt-c');
    if (node instanceof HTMLElement) {
      node.style.removeProperty('color');
    }
  });

  if (colorKeyOrHex) {
    span.appendChild(fragment);
    range.insertNode(span);
    sel.removeAllRanges();
    const next = root.ownerDocument.createRange();
    next.selectNodeContents(span);
    sel.addRange(next);
  } else {
    range.insertNode(fragment);
  }
}

export function applyHighlightToSelection(root: HTMLElement, highlightKeyOrHex?: string): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || range.collapsed) return;

  const span = root.ownerDocument.createElement('span');
  if (highlightKeyOrHex) {
    if (isRichHighlightKey(highlightKeyOrHex)) {
      span.setAttribute('data-rt-h', highlightKeyOrHex);
    } else {
      span.style.backgroundColor = highlightKeyOrHex;
    }
  }

  const fragment = range.extractContents();
  const innerHighlighted = fragment.querySelectorAll('[data-rt-h], mark, span[style*="background"]');
  innerHighlighted.forEach((node) => {
    node.removeAttribute('data-rt-h');
    if (node instanceof HTMLElement) {
      node.style.removeProperty('background-color');
    }
  });

  if (highlightKeyOrHex) {
    span.appendChild(fragment);
    range.insertNode(span);
    sel.removeAllRanges();
    const next = root.ownerDocument.createRange();
    next.selectNodeContents(span);
    sel.addRange(next);
  } else {
    range.insertNode(fragment);
  }
}

export function applyFontStyleToSelection(
  root: HTMLElement,
  opts: { fontFamily?: string; fontSizePx?: number }
): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || range.collapsed) return;

  const fragment = range.extractContents();
  fragment.querySelectorAll('span[style]').forEach((node) => {
    if (!(node instanceof HTMLElement)) return;
    if (opts.fontFamily !== undefined) node.style.removeProperty('font-family');
    if (opts.fontSizePx !== undefined) node.style.removeProperty('font-size');
  });

  const span = root.ownerDocument.createElement('span');
  if (opts.fontFamily) span.style.fontFamily = opts.fontFamily;
  if (opts.fontSizePx) span.style.fontSize = `${opts.fontSizePx}px`;

  if (span.style.cssText) {
    span.appendChild(fragment);
    range.insertNode(span);
    sel.removeAllRanges();
    const next = root.ownerDocument.createRange();
    next.selectNodeContents(span);
    sel.addRange(next);
  } else {
    range.insertNode(fragment);
  }
}

export function clearFormattingOnSelection(root: HTMLElement): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  if (range.collapsed) {
    // Try clearing the closest formatted span around caret while keeping text
    const styled = findEnclosingTag(
      range.startContainer,
      root,
      new Set(['SPAN', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'STRIKE', 'MARK', 'SUB', 'SUP', 'H1', 'H2', 'H3'])
    );
    if (!styled) return;
    const text = styled.textContent || '';
    const textNode = root.ownerDocument.createTextNode(text);
    styled.parentNode?.replaceChild(textNode, styled);
    sel.removeAllRanges();
    const r = root.ownerDocument.createRange();
    r.selectNodeContents(textNode);
    sel.addRange(r);
    return;
  }

  const fragment = range.extractContents();
  const wrapper = root.ownerDocument.createElement('div');
  wrapper.appendChild(fragment);

  // Strip inline styles/formatting elements while preserving paragraph breaks and text
  wrapper.querySelectorAll('strong, b, em, i, u, s, strike, mark, sub, sup, span').forEach((el) => {
    const parent = el.parentNode;
    if (!parent) return;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  });
  wrapper.querySelectorAll('h1, h2, h3, blockquote').forEach((el) => {
    const p = root.ownerDocument.createElement('p');
    while (el.firstChild) p.appendChild(el.firstChild);
    el.parentNode?.replaceChild(p, el);
  });
  wrapper.querySelectorAll('[style], [data-rt-b], [data-rt-c], [data-rt-h]').forEach((el) => {
    if (el.closest('figure[data-rt-img="1"]')) return;
    el.removeAttribute('style');
    el.removeAttribute('data-rt-b');
    el.removeAttribute('data-rt-c');
    el.removeAttribute('data-rt-h');
  });

  const cleanFrag = root.ownerDocument.createDocumentFragment();
  while (wrapper.firstChild) {
    cleanFrag.appendChild(wrapper.firstChild);
  }
  range.insertNode(cleanFrag);
}

export function applyAlignmentToSelection(root: HTMLElement, align: TextAlignment): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  const blocks = ensureSelectedBlocks(root, range);
  for (const b of blocks) {
    b.style.textAlign = align;
  }
}

export function applyDirectionToSelection(root: HTMLElement, dir: TextDirection): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  const blocks = ensureSelectedBlocks(root, range);
  for (const b of blocks) {
    b.setAttribute('dir', dir);
    if (!b.style.textAlign) {
      b.style.textAlign = dir === 'rtl' ? 'right' : 'left';
    }
  }
}

export function applyLineSpacingToSelection(root: HTMLElement, lineHeight: string): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  const blocks = ensureSelectedBlocks(root, range);
  for (const b of blocks) {
    if (lineHeight === 'normal') b.style.removeProperty('line-height');
    else b.style.lineHeight = lineHeight;
  }
}

export function applyParagraphSpacing(root: HTMLElement, mode: 'compact' | 'normal' | 'spacious'): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  const blocks = ensureSelectedBlocks(root, range);
  for (const b of blocks) {
    if (mode === 'compact') {
      b.style.marginTop = '2px';
      b.style.marginBottom = '2px';
    } else if (mode === 'normal') {
      b.style.removeProperty('margin-top');
      b.style.removeProperty('margin-bottom');
    } else {
      b.style.marginTop = '8px';
      b.style.marginBottom = '10px';
    }
  }
}

export function applyIndentToSelection(root: HTMLElement, delta: 1 | -1): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  // If inside a list, execCommand handles nested multi-level indentation naturally!
  const listItem = findEnclosingTag(range.startContainer, root, new Set(['LI']));
  if (listItem && typeof document.execCommand === 'function') {
    document.execCommand(delta > 0 ? 'indent' : 'outdent', false);
    return;
  }

  const blocks = ensureSelectedBlocks(root, range);
  for (const b of blocks) {
    const current = parseInt(b.style.paddingInlineStart || b.style.marginInlineStart || '0', 10) || 0;
    const next = Math.max(0, Math.min(120, current + delta * 24));
    if (next === 0) {
      b.style.removeProperty('padding-inline-start');
    } else {
      b.style.paddingInlineStart = `${next}px`;
    }
  }
}

export function applyHeadingStyleToSelection(root: HTMLElement, heading: HeadingStyle): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  const doc = root.ownerDocument;
  const blocks = ensureSelectedBlocks(root, range);
  for (const b of blocks) {
    if (b.tagName.toLowerCase() === heading) continue;
    if (b.tagName === 'LI') continue;
    const replacement = doc.createElement(heading);
    if (b.getAttribute('dir')) replacement.setAttribute('dir', b.getAttribute('dir')!);
    if (b.style.textAlign) replacement.style.textAlign = b.style.textAlign;
    while (b.firstChild) replacement.appendChild(b.firstChild);
    b.parentNode?.replaceChild(replacement, b);
  }
}

export function toggleListOnSelection(root: HTMLElement, listType: 'ul' | 'ol'): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  if (typeof document.execCommand === 'function') {
    document.execCommand(listType === 'ul' ? 'insertUnorderedList' : 'insertOrderedList', false);
    return;
  }

  const doc = root.ownerDocument;
  const list = doc.createElement(listType);
  const li = doc.createElement('li');
  if (!range.collapsed) {
    li.appendChild(range.extractContents());
  } else {
    li.appendChild(doc.createElement('br'));
  }
  list.appendChild(li);
  range.insertNode(list);
}

export function insertSafeLinkAtSelection(root: HTMLElement, rawUrl: string, linkLabel?: string): boolean {
  const safeHref = sanitizeSafeHttpHref(rawUrl);
  if (!safeHref) return false;

  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return false;

  const doc = root.ownerDocument;
  const anchor = doc.createElement('a');
  anchor.setAttribute('href', safeHref);
  anchor.setAttribute('target', '_blank');
  anchor.setAttribute('rel', 'noopener noreferrer nofollow');

  if (!range.collapsed) {
    const content = range.extractContents();
    if (linkLabel && linkLabel.trim()) {
      anchor.textContent = linkLabel.trim();
    } else {
      anchor.appendChild(content);
    }
  } else {
    anchor.textContent = (linkLabel && linkLabel.trim()) || safeHref;
  }

  range.insertNode(anchor);
  const nextRange = doc.createRange();
  nextRange.setStartAfter(anchor);
  nextRange.collapse(true);
  sel.removeAllRanges();
  sel.addRange(nextRange);
  return true;
}

export function insertTableAtSelection(root: HTMLElement, rows: number, cols: number): void {
  const safeRows = Math.max(1, Math.min(12, rows));
  const safeCols = Math.max(1, Math.min(8, cols));
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  const doc = root.ownerDocument;
  const table = doc.createElement('table');
  const thead = doc.createElement('thead');
  const headRow = doc.createElement('tr');
  for (let c = 0; c < safeCols; c++) {
    const th = doc.createElement('th');
    th.textContent = `عنوان ${c + 1}`;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = doc.createElement('tbody');
  for (let r = 1; r < safeRows; r++) {
    const tr = doc.createElement('tr');
    for (let c = 0; c < safeCols; c++) {
      const td = doc.createElement('td');
      td.appendChild(doc.createElement('br'));
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);

  range.deleteContents();
  range.insertNode(table);
  const afterP = doc.createElement('p');
  afterP.appendChild(doc.createElement('br'));
  table.parentNode?.insertBefore(afterP, table.nextSibling);

  const firstCell = table.querySelector('th, td');
  if (firstCell) {
    const r = doc.createRange();
    r.selectNodeContents(firstCell);
    sel.removeAllRanges();
    sel.addRange(r);
  }
}

export function modifyCurrentTable(
  root: HTMLElement,
  action: 'addRow' | 'addCol' | 'delRow' | 'delCol' | 'delTable'
): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const cell = findEnclosingTag(sel.getRangeAt(0).startContainer, root, new Set(['TD', 'TH']));
  const table = findEnclosingTag(sel.getRangeAt(0).startContainer, root, new Set(['TABLE'])) as HTMLTableElement | null;
  if (!table) return false;

  const doc = root.ownerDocument;
  if (action === 'delTable') {
    table.remove();
    return true;
  }

  const tr = cell?.closest('tr');
  if (!tr) return false;
  const colIdx = Array.from(tr.children).indexOf(cell!);

  if (action === 'addRow') {
    const nextTr = doc.createElement('tr');
    const colCount = tr.children.length || 2;
    for (let i = 0; i < colCount; i++) {
      const td = doc.createElement('td');
      td.appendChild(doc.createElement('br'));
      nextTr.appendChild(td);
    }
    tr.parentNode?.insertBefore(nextTr, tr.nextSibling);
    return true;
  }

  if (action === 'delRow') {
    const allRows = table.querySelectorAll('tr');
    if (allRows.length <= 1) {
      table.remove();
    } else {
      tr.remove();
    }
    return true;
  }

  if (action === 'addCol') {
    table.querySelectorAll('tr').forEach((row) => {
      const isHead = Boolean(row.closest('thead')) || row.firstElementChild?.tagName === 'TH';
      const newCell = doc.createElement(isHead ? 'th' : 'td');
      if (isHead) newCell.textContent = 'عمود';
      else newCell.appendChild(doc.createElement('br'));
      const refCell = row.children[colIdx + 1] || null;
      row.insertBefore(newCell, refCell);
    });
    return true;
  }

  if (action === 'delCol') {
    const rows = table.querySelectorAll('tr');
    const colCount = rows[0]?.children.length || 0;
    if (colCount <= 1) {
      table.remove();
    } else {
      rows.forEach((row) => {
        if (row.children[colIdx]) row.children[colIdx].remove();
      });
    }
    return true;
  }

  return false;
}

export function findAndReplaceInEditor(
  root: HTMLElement,
  query: string,
  replacement: string,
  replaceAll: boolean
): number {
  const cleanQuery = query;
  if (!cleanQuery) return 0;

  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let n: Node | null;
  while ((n = walker.nextNode())) {
    if (n.nodeValue && n.nodeValue.toLowerCase().includes(cleanQuery.toLowerCase())) {
      textNodes.push(n as Text);
    }
  }

  let count = 0;
  const qLower = cleanQuery.toLowerCase();

  for (const node of textNodes) {
    const text = node.nodeValue || '';
    if (replaceAll) {
      let idx = 0;
      let nextText = '';
      while (idx < text.length) {
        const hit = text.toLowerCase().indexOf(qLower, idx);
        if (hit === -1) {
          nextText += text.slice(idx);
          break;
        }
        nextText += text.slice(idx, hit) + replacement;
        idx = hit + cleanQuery.length;
        count++;
      }
      node.nodeValue = nextText;
    } else if (count === 0) {
      const hit = text.toLowerCase().indexOf(qLower);
      if (hit !== -1) {
        node.nodeValue = text.slice(0, hit) + replacement + text.slice(hit + cleanQuery.length);
        count = 1;
        break;
      }
    }
  }
  return count;
}

export function countMatchesInEditor(root: HTMLElement, query: string): number {
  if (!query) return 0;
  const qLower = query.toLowerCase();
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let count = 0;
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const val = (n.nodeValue || '').toLowerCase();
    let idx = 0;
    while ((idx = val.indexOf(qLower, idx)) !== -1) {
      count++;
      idx += qLower.length;
    }
  }
  return count;
}

export interface InsertInlineImageOptions {
  dataUrl: string;
  origId?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  alt?: string;
  caption?: string;
  align?: InlineImageAlignment;
  widthPercent?: number;
}

function clampImageWidthPercent(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 75;
  return Math.max(20, Math.min(100, Math.round(value)));
}

function createWritableParagraph(doc: Document): HTMLParagraphElement {
  const p = doc.createElement('p');
  p.appendChild(doc.createElement('br'));
  return p;
}

export function insertImageFigureAtSelection(
  root: HTMLElement,
  opts: InsertInlineImageOptions
): HTMLElement | null {
  if (!isSafeInlineImageDataUrl(opts.dataUrl)) return null;

  const doc = root.ownerDocument;
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return null;

  const align: InlineImageAlignment = opts.align || 'center';
  const widthPercent = clampImageWidthPercent(opts.widthPercent);

  const figure = doc.createElement('figure');
  figure.setAttribute('data-rt-img', '1');
  figure.setAttribute('data-rt-align', align);
  figure.setAttribute('data-rt-width', String(widthPercent));
  figure.setAttribute('dir', 'auto');
  figure.setAttribute('contenteditable', 'false');
  figure.style.width = `${widthPercent}%`;

  const img = doc.createElement('img');
  img.setAttribute('src', opts.dataUrl.trim());
  if (opts.origId && isValidRichImageOrigId(opts.origId)) {
    img.setAttribute('data-rt-orig-id', opts.origId.trim());
  }
  if (typeof opts.naturalWidth === 'number' && opts.naturalWidth > 0) {
    img.setAttribute('data-rt-w', String(Math.round(opts.naturalWidth)));
  }
  if (typeof opts.naturalHeight === 'number' && opts.naturalHeight > 0) {
    img.setAttribute('data-rt-h', String(Math.round(opts.naturalHeight)));
  }
  img.setAttribute('alt', (opts.alt || opts.caption || 'صورة داخل النص').trim());
  img.setAttribute('loading', 'lazy');
  figure.appendChild(img);

  const cleanCaption = (opts.caption || '').trim();
  if (cleanCaption) {
    const figcaption = doc.createElement('figcaption');
    figcaption.textContent = cleanCaption;
    figure.appendChild(figcaption);
  }

  range.deleteContents();

  // If caret is inside an inline/block element nested under root (not root itself), split cleanly or place after block
  let insertContainer: Node = range.startContainer;
  if (insertContainer !== root && !root.contains(insertContainer)) return null;

  // Avoid nesting <figure> inside <p>, <h1>-<h3>, <span>, <strong>, etc.
  let topBlock: HTMLElement | null = null;
  let cur: Node | null = insertContainer.nodeType === Node.TEXT_NODE ? insertContainer.parentNode : insertContainer;
  while (cur && cur !== root) {
    if (cur instanceof HTMLElement && cur.parentNode === root) {
      topBlock = cur;
      break;
    }
    cur = cur.parentNode;
  }

  const afterP = createWritableParagraph(doc);

  if (topBlock && topBlock.tagName !== 'TABLE' && topBlock.tagName !== 'UL' && topBlock.tagName !== 'OL') {
    const isRangeAtStartOfBlock = (() => {
      const test = doc.createRange();
      test.selectNodeContents(topBlock);
      test.setEnd(range.startContainer, range.startOffset);
      return test.toString().length === 0;
    })();

    const isRangeAtEndOfBlock = (() => {
      const test = doc.createRange();
      test.selectNodeContents(topBlock);
      test.setStart(range.endContainer, range.endOffset);
      return test.toString().length === 0;
    })();

    if (isRangeAtStartOfBlock) {
      root.insertBefore(figure, topBlock);
      if (!figure.previousSibling) {
        root.insertBefore(createWritableParagraph(doc), figure);
      }
      if (!topBlock.textContent?.trim() && topBlock.querySelectorAll('img').length === 0) {
        // Keep empty block below as writable area
        const nextRange = doc.createRange();
        nextRange.setStart(topBlock, 0);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        return figure;
      }
      const nextRange = doc.createRange();
      nextRange.setStart(topBlock, 0);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      return figure;
    }

    if (!isRangeAtEndOfBlock) {
      // Split block at caret so text before stays above and text after stays below
      const afterRange = doc.createRange();
      afterRange.setStart(range.endContainer, range.endOffset);
      afterRange.setEndAfter(topBlock.lastChild || topBlock);
      const trailingFrag = afterRange.extractContents();
      const trailingBlock = doc.createElement(
        topBlock.tagName === 'H1' || topBlock.tagName === 'H2' || topBlock.tagName === 'H3' ? 'p' : topBlock.tagName.toLowerCase()
      );
      trailingBlock.appendChild(trailingFrag);
      if (!trailingBlock.textContent?.trim() && trailingBlock.querySelectorAll('img, br').length === 0) {
        trailingBlock.appendChild(doc.createElement('br'));
      }
      root.insertBefore(figure, topBlock.nextSibling);
      root.insertBefore(trailingBlock, figure.nextSibling);
      const nextRange = doc.createRange();
      nextRange.setStart(trailingBlock, 0);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      return figure;
    }

    // Caret at end of block
    root.insertBefore(figure, topBlock.nextSibling);
    root.insertBefore(afterP, figure.nextSibling);
  } else if (topBlock) {
    root.insertBefore(figure, topBlock.nextSibling);
    root.insertBefore(afterP, figure.nextSibling);
  } else {
    range.insertNode(figure);
    if (!figure.previousSibling) {
      figure.parentNode?.insertBefore(createWritableParagraph(doc), figure);
    }
    figure.parentNode?.insertBefore(afterP, figure.nextSibling);
  }

  // Place caret in paragraph immediately after figure so user can keep typing immediately
  const nextEditable = figure.nextSibling;
  if (nextEditable) {
    const nextRange = doc.createRange();
    nextRange.setStart(nextEditable, 0);
    nextRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nextRange);
  }

  return figure;
}

export function readImageFigureMeta(figure: HTMLElement): {
  align: InlineImageAlignment;
  widthPercent: number;
  caption: string;
  alt: string;
} {
  const alignRaw = figure.getAttribute('data-rt-align');
  const align: InlineImageAlignment =
    alignRaw === 'right' || alignRaw === 'left' || alignRaw === 'center' ? alignRaw : 'center';
  const widthRaw = parseInt(figure.getAttribute('data-rt-width') || figure.style.width || '75', 10);
  const widthPercent = clampImageWidthPercent(widthRaw);
  const caption = figure.querySelector('figcaption')?.textContent || '';
  const alt = figure.querySelector('img')?.getAttribute('alt') || '';
  return { align, widthPercent, caption, alt };
}

export function updateImageFigure(
  figure: HTMLElement,
  updates: Partial<{
    dataUrl: string;
    origId: string | null;
    naturalWidth: number | null;
    naturalHeight: number | null;
    alt: string;
    caption: string;
    align: InlineImageAlignment;
    widthPercent: number;
  }>
): boolean {
  if (!figure.isConnected) return false;
  const doc = figure.ownerDocument;
  const img = figure.querySelector('img');
  if (!img) return false;

  if (updates.dataUrl !== undefined) {
    if (!isSafeInlineImageDataUrl(updates.dataUrl)) return false;
    img.setAttribute('src', updates.dataUrl.trim());
  }

  if (updates.origId !== undefined) {
    if (updates.origId && isValidRichImageOrigId(updates.origId)) {
      img.setAttribute('data-rt-orig-id', updates.origId.trim());
    } else {
      img.removeAttribute('data-rt-orig-id');
    }
  }

  if (updates.naturalWidth !== undefined) {
    if (typeof updates.naturalWidth === 'number' && updates.naturalWidth > 0) {
      img.setAttribute('data-rt-w', String(Math.round(updates.naturalWidth)));
    } else {
      img.removeAttribute('data-rt-w');
    }
  }

  if (updates.naturalHeight !== undefined) {
    if (typeof updates.naturalHeight === 'number' && updates.naturalHeight > 0) {
      img.setAttribute('data-rt-h', String(Math.round(updates.naturalHeight)));
    } else {
      img.removeAttribute('data-rt-h');
    }
  }

  if (updates.align !== undefined) {
    figure.setAttribute('data-rt-align', updates.align);
  }

  if (updates.widthPercent !== undefined) {
    const clamped = clampImageWidthPercent(updates.widthPercent);
    figure.setAttribute('data-rt-width', String(clamped));
    figure.style.width = `${clamped}%`;
  }

  if (updates.caption !== undefined) {
    const rawCaption = updates.caption;
    const cleanCaption = rawCaption.trim();
    let figcaption = figure.querySelector('figcaption');
    if (cleanCaption) {
      if (!figcaption) {
        figcaption = doc.createElement('figcaption');
        figure.appendChild(figcaption);
      }
      figcaption.textContent = rawCaption;
      img.setAttribute('alt', cleanCaption);
    } else if (figcaption) {
      figcaption.remove();
      if (updates.alt === undefined) {
        img.setAttribute('alt', 'صورة داخل النص');
      }
    }
  }

  if (updates.alt !== undefined) {
    img.setAttribute('alt', updates.alt.trim() || 'صورة داخل النص');
  }

  return true;
}

export function insertWritableParagraphAroundFigure(
  root: HTMLElement,
  figure: HTMLElement,
  position: 'before' | 'after'
): void {
  if (!figure.isConnected || !root.contains(figure)) return;
  const doc = root.ownerDocument;
  const p = createWritableParagraph(doc);
  if (position === 'before') {
    figure.parentNode?.insertBefore(p, figure);
  } else {
    figure.parentNode?.insertBefore(p, figure.nextSibling);
  }
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (sel) {
    const r = doc.createRange();
    r.setStart(p, 0);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  root.focus({ preventScroll: true });
}

export function removeImageFigure(root: HTMLElement, figure: HTMLElement): void {
  if (!figure.isConnected) return;
  const doc = root.ownerDocument;
  const prev = figure.previousSibling;
  const next = figure.nextSibling;
  figure.remove();

  let target: Node | null = next || prev;
  if (!target && root.childNodes.length === 0) {
    const p = createWritableParagraph(doc);
    root.appendChild(p);
    target = p;
  }

  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (sel && target) {
    const r = doc.createRange();
    r.selectNodeContents(target);
    r.collapse(target === next);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  root.focus({ preventScroll: true });
}
