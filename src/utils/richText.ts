export type RichTextColorKey = 'red' | 'blue' | 'green' | 'amber' | 'purple' | 'teal';
export type RichHighlightKey = 'yellow' | 'green' | 'cyan' | 'pink' | 'amber' | 'purple';

export interface RichTextSegment {
  text: string;
  bold?: boolean;
  color?: RichTextColorKey;
  highlight?: RichHighlightKey;
}

export interface RichPaletteOption<T extends string> {
  key: T;
  label: string;
  swatchHex: string;
}

export const RICH_TEXT_COLORS: RichPaletteOption<RichTextColorKey>[] = [
  { key: 'red', label: 'أحمر (تحذير)', swatchHex: '#e11d48' },
  { key: 'blue', label: 'أزرق سريري', swatchHex: '#0284c7' },
  { key: 'green', label: 'أخضر علاجي', swatchHex: '#059669' },
  { key: 'amber', label: 'برتقالي (تنبيه)', swatchHex: '#d97706' },
  { key: 'purple', label: 'بنفسجي', swatchHex: '#9333ea' },
  { key: 'teal', label: 'تركوازي', swatchHex: '#0d9488' },
];

export const RICH_HIGHLIGHT_COLORS: RichPaletteOption<RichHighlightKey>[] = [
  { key: 'yellow', label: 'تظليل أصفر', swatchHex: '#fde047' },
  { key: 'green', label: 'تظليل أخضر', swatchHex: '#86efac' },
  { key: 'cyan', label: 'تظليل سماوي', swatchHex: '#7dd3fc' },
  { key: 'pink', label: 'تظليل وردي', swatchHex: '#fda4af' },
  { key: 'amber', label: 'تظليل برتقالي', swatchHex: '#fcd34d' },
  { key: 'purple', label: 'تظليل بنفسجي', swatchHex: '#d8b4fe' },
];

const VALID_COLOR_KEYS = new Set<string>(RICH_TEXT_COLORS.map((c) => c.key));
const VALID_HIGHLIGHT_KEYS = new Set<string>(RICH_HIGHLIGHT_COLORS.map((h) => h.key));

export function isRichTextColorKey(val?: string | null): val is RichTextColorKey {
  return typeof val === 'string' && VALID_COLOR_KEYS.has(val);
}

export function isRichHighlightKey(val?: string | null): val is RichHighlightKey {
  return typeof val === 'string' && VALID_HIGHLIGHT_KEYS.has(val);
}

function sameSegmentStyle(a: RichTextSegment, b: RichTextSegment): boolean {
  return (
    Boolean(a.bold) === Boolean(b.bold) &&
    (a.color || undefined) === (b.color || undefined) &&
    (a.highlight || undefined) === (b.highlight || undefined)
  );
}

export function mergeSegments(segments: RichTextSegment[]): RichTextSegment[] {
  const result: RichTextSegment[] = [];
  for (const seg of segments) {
    if (!seg.text) continue;
    const normalized: RichTextSegment = {
      text: seg.text,
      ...(seg.bold ? { bold: true } : {}),
      ...(seg.color ? { color: seg.color } : {}),
      ...(seg.highlight ? { highlight: seg.highlight } : {}),
    };
    const prev = result[result.length - 1];
    if (prev && sameSegmentStyle(prev, normalized)) {
      prev.text += normalized.text;
    } else {
      result.push(normalized);
    }
  }
  return result;
}

const TOKEN_RE = /\[(\/?)(b|c|h)(?:=([a-z]+))?\]/g;

/**
 * Safely parses canonical rich text markup ([b], [c=...], [h=...]) into segments.
 * Unrecognized bracket sequences (like "[500 mg]" or "[FDA]") are preserved verbatim as plain text.
 * Zero HTML parsing, zero XSS surface.
 */
export function parseRichText(raw?: string | null): RichTextSegment[] {
  if (!raw) return [];

  const segments: RichTextSegment[] = [];
  let boldDepth = 0;
  const colorStack: RichTextColorKey[] = [];
  const highlightStack: RichHighlightKey[] = [];

  let lastIndex = 0;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  const pushText = (text: string) => {
    if (!text) return;
    segments.push({
      text,
      ...(boldDepth > 0 ? { bold: true } : {}),
      ...(colorStack.length > 0 ? { color: colorStack[colorStack.length - 1] } : {}),
      ...(highlightStack.length > 0
        ? { highlight: highlightStack[highlightStack.length - 1] }
        : {}),
    });
  };

  while ((match = TOKEN_RE.exec(raw)) !== null) {
    const [fullMatch, slash, tagName, arg] = match;
    const isClose = slash === '/';

    let isValidToken = false;
    if (!isClose) {
      if (tagName === 'b' && !arg) isValidToken = true;
      else if (tagName === 'c' && isRichTextColorKey(arg)) isValidToken = true;
      else if (tagName === 'h' && isRichHighlightKey(arg)) isValidToken = true;
    } else {
      if (!arg && (tagName === 'b' || tagName === 'c' || tagName === 'h')) {
        isValidToken = true;
      }
    }

    if (!isValidToken) {
      continue;
    }

    if (match.index > lastIndex) {
      pushText(raw.slice(lastIndex, match.index));
    }
    lastIndex = match.index + fullMatch.length;

    if (!isClose) {
      if (tagName === 'b') boldDepth += 1;
      else if (tagName === 'c' && isRichTextColorKey(arg)) colorStack.push(arg);
      else if (tagName === 'h' && isRichHighlightKey(arg)) highlightStack.push(arg);
    } else {
      if (tagName === 'b' && boldDepth > 0) boldDepth -= 1;
      else if (tagName === 'c' && colorStack.length > 0) colorStack.pop();
      else if (tagName === 'h' && highlightStack.length > 0) highlightStack.pop();
    }
  }

  if (lastIndex < raw.length) {
    pushText(raw.slice(lastIndex));
  }

  return mergeSegments(segments);
}

export function serializeSegmentsToMarkup(segments: RichTextSegment[]): string {
  const merged = mergeSegments(segments);
  return merged
    .map((seg) => {
      let out = seg.text;
      if (seg.bold) out = `[b]${out}[/b]`;
      if (seg.color) out = `[c=${seg.color}]${out}[/c]`;
      if (seg.highlight) out = `[h=${seg.highlight}]${out}[/h]`;
      return out;
    })
    .join('');
}

import {
  convertRichTextToSafeHtml,
  extractPlainTextFromRichHtml,
  isRichHtmlContent,
  sanitizeRichHtml,
  sanitizeSafeHttpHref,
  serializeRichEditorElement,
} from './richHtmlSanitizer';

export {
  convertRichTextToSafeHtml,
  extractPlainTextFromRichHtml,
  isRichHtmlContent,
  sanitizeRichHtml,
  sanitizeSafeHttpHref,
  serializeRichEditorElement,
};

export function stripRichTextFormatting(raw?: string | null): string {
  if (!raw) return '';
  let intermediate = raw;
  if (intermediate.includes('[')) {
    intermediate = parseRichText(intermediate)
      .map((seg) => seg.text)
      .join('');
  }
  if (isRichHtmlContent(intermediate)) {
    intermediate = extractPlainTextFromRichHtml(intermediate);
  }
  return intermediate;
}

export function hasRichTextContent(raw?: string | null): boolean {
  if (!raw) return false;
  if (stripRichTextFormatting(raw).trim().length > 0) return true;
  return /<img\b[^>]*src\s*=\s*["']data:image\/(?:jpeg|png|webp);base64,/i.test(raw);
}

export type RichFormatOperation =
  | { type: 'toggleBold' }
  | { type: 'setColor'; color?: RichTextColorKey }
  | { type: 'setHighlight'; highlight?: RichHighlightKey }
  | { type: 'clear' };

export function inspectRangeFormat(
  segments: RichTextSegment[],
  startOffset: number,
  endOffset: number
): {
  isBold: boolean;
  activeColor?: RichTextColorKey;
  activeHighlight?: RichHighlightKey;
  hasAnyFormat: boolean;
} {
  if (segments.length === 0) {
    return { isBold: false, hasAnyFormat: false };
  }

  if (startOffset === endOffset) {
    let cursor = 0;
    for (const seg of segments) {
      const segEnd = cursor + seg.text.length;
      if (startOffset >= cursor && startOffset <= segEnd) {
        // Prefer the segment ending at cursor if at boundary only when cursor > 0 and inside format
        const atEndOfFormatted =
          startOffset === segEnd && (seg.bold || seg.color || seg.highlight);
        const insideSegment = startOffset > cursor && startOffset < segEnd;
        const atStartOfSegment = startOffset === cursor && startOffset === 0;
        if (insideSegment || atEndOfFormatted || atStartOfSegment) {
          return {
            isBold: Boolean(seg.bold),
            activeColor: seg.color,
            activeHighlight: seg.highlight,
            hasAnyFormat: Boolean(seg.bold || seg.color || seg.highlight),
          };
        }
      }
      cursor = segEnd;
    }
    return { isBold: false, hasAnyFormat: false };
  }

  const from = Math.min(startOffset, endOffset);
  const to = Math.max(startOffset, endOffset);
  let cursor = 0;
  let coveredChars = 0;
  let allBold = true;
  let firstColor: RichTextColorKey | undefined;
  let colorUniform = true;
  let firstHighlight: RichHighlightKey | undefined;
  let highlightUniform = true;
  let anyFormat = false;

  for (const seg of segments) {
    const segStart = cursor;
    const segEnd = cursor + seg.text.length;
    cursor = segEnd;

    const overlapStart = Math.max(from, segStart);
    const overlapEnd = Math.min(to, segEnd);
    if (overlapStart >= overlapEnd) continue;

    const slice = seg.text.slice(overlapStart - segStart, overlapEnd - segStart);
    if (!slice.replace(/\n/g, '')) continue;

    coveredChars += slice.length;
    if (!seg.bold) allBold = false;
    if (seg.bold || seg.color || seg.highlight) anyFormat = true;

    if (coveredChars === slice.length) {
      firstColor = seg.color;
      firstHighlight = seg.highlight;
    } else {
      if (seg.color !== firstColor) colorUniform = false;
      if (seg.highlight !== firstHighlight) highlightUniform = false;
    }
  }

  return {
    isBold: coveredChars > 0 && allBold,
    activeColor: colorUniform ? firstColor : undefined,
    activeHighlight: highlightUniform ? firstHighlight : undefined,
    hasAnyFormat: anyFormat,
  };
}

export function applyFormatToSegments(
  segments: RichTextSegment[],
  startOffset: number,
  endOffset: number,
  op: RichFormatOperation
): RichTextSegment[] {
  const from = Math.min(startOffset, endOffset);
  const to = Math.max(startOffset, endOffset);
  if (from >= to) return mergeSegments(segments);

  let nextBoldValue = true;
  if (op.type === 'toggleBold') {
    const info = inspectRangeFormat(segments, from, to);
    nextBoldValue = !info.isBold;
  }

  const nextSegments: RichTextSegment[] = [];
  let cursor = 0;

  for (const seg of segments) {
    const segStart = cursor;
    const segEnd = cursor + seg.text.length;
    cursor = segEnd;

    if (segEnd <= from || segStart >= to) {
      nextSegments.push({ ...seg });
      continue;
    }

    const beforeLen = Math.max(0, from - segStart);
    const afterStart = Math.min(seg.text.length, to - segStart);

    if (beforeLen > 0) {
      nextSegments.push({
        ...seg,
        text: seg.text.slice(0, beforeLen),
      });
    }

    const middleText = seg.text.slice(beforeLen, afterStart);
    if (middleText) {
      const updated: RichTextSegment = { ...seg, text: middleText };
      if (op.type === 'toggleBold') {
        if (nextBoldValue) updated.bold = true;
        else delete updated.bold;
      } else if (op.type === 'setColor') {
        if (op.color) updated.color = op.color;
        else delete updated.color;
      } else if (op.type === 'setHighlight') {
        if (op.highlight) updated.highlight = op.highlight;
        else delete updated.highlight;
      } else if (op.type === 'clear') {
        delete updated.bold;
        delete updated.color;
        delete updated.highlight;
      }
      nextSegments.push(updated);
    }

    if (afterStart < seg.text.length) {
      nextSegments.push({
        ...seg,
        text: seg.text.slice(afterStart),
      });
    }
  }

  return mergeSegments(nextSegments);
}

/**
 * Finds the start/end character offsets of the contiguous formatted run at `caretOffset`
 * (used when the pharmacist taps Clear Format inside a colored/highlighted phrase).
 */
export function findFormattedSpanAtOffset(
  segments: RichTextSegment[],
  caretOffset: number
): { start: number; end: number } | null {
  let cursor = 0;
  for (const seg of segments) {
    const segStart = cursor;
    const segEnd = cursor + seg.text.length;
    cursor = segEnd;
    if (caretOffset >= segStart && caretOffset <= segEnd) {
      if (seg.bold || seg.color || seg.highlight) {
        return { start: segStart, end: segEnd };
      }
    }
  }
  return null;
}

// =========================================================================
// Safe ContentEditable DOM Sync Helpers (Pure DOM API, ZERO innerHTML!)
// =========================================================================

export function renderSegmentsIntoElement(
  container: HTMLElement,
  segments: RichTextSegment[]
): void {
  const doc = container.ownerDocument;
  const fragment = doc.createDocumentFragment();
  const merged = mergeSegments(segments);

  if (merged.length === 0) {
    container.replaceChildren();
    return;
  }

  let endedWithNewline = false;

  for (let sIdx = 0; sIdx < merged.length; sIdx++) {
    const seg = merged[sIdx];
    const lines = seg.text.split('\n');
    const isFormatted = Boolean(seg.bold || seg.color || seg.highlight);

    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      if (lIdx > 0) {
        fragment.appendChild(doc.createElement('br'));
      }
      const lineText = lines[lIdx];
      if (lineText.length > 0) {
        if (isFormatted) {
          const span = doc.createElement('span');
          if (seg.bold) span.setAttribute('data-rt-b', '1');
          if (seg.color) span.setAttribute('data-rt-c', seg.color);
          if (seg.highlight) span.setAttribute('data-rt-h', seg.highlight);
          span.appendChild(doc.createTextNode(lineText));
          fragment.appendChild(span);
        } else {
          fragment.appendChild(doc.createTextNode(lineText));
        }
      }
    }

    if (sIdx === merged.length - 1) {
      endedWithNewline = seg.text.endsWith('\n');
    }
  }

  // Ensure a trailing <br> makes a blank final line editable/visible
  if (endedWithNewline) {
    fragment.appendChild(doc.createElement('br'));
  }

  container.replaceChildren(fragment);
}

interface ActiveStyle {
  bold?: boolean;
  color?: RichTextColorKey;
  highlight?: RichHighlightKey;
}

const BLOCK_TAG_NAMES = new Set(['DIV', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE']);

function readStyleFromElement(el: HTMLElement, inherited: ActiveStyle): ActiveStyle {
  const next: ActiveStyle = { ...inherited };
  const tag = el.tagName;

  if (tag === 'B' || tag === 'STRONG' || el.getAttribute('data-rt-b') === '1') {
    next.bold = true;
  }

  const cAttr = el.getAttribute('data-rt-c');
  if (isRichTextColorKey(cAttr)) {
    next.color = cAttr;
  }

  const hAttr = el.getAttribute('data-rt-h');
  if (isRichHighlightKey(hAttr)) {
    next.highlight = hAttr;
  } else if (tag === 'MARK' && !next.highlight) {
    next.highlight = 'yellow';
  }

  return next;
}

export function readElementToSegments(container: HTMLElement): RichTextSegment[] {
  const out: RichTextSegment[] = [];

  const pushPiece = (text: string, style: ActiveStyle) => {
    if (!text) return;
    out.push({
      text,
      ...(style.bold ? { bold: true } : {}),
      ...(style.color ? { color: style.color } : {}),
      ...(style.highlight ? { highlight: style.highlight } : {}),
    });
  };

  const walk = (node: Node, style: ActiveStyle, isRoot: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      pushPiece(node.nodeValue || '', style);
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;

    if (tag === 'BR') {
      // Ignore the single synthetic trailing <br> browsers put inside empty block lines
      const parent = el.parentElement;
      const isTrailingSentinelBr =
        parent &&
        !el.nextSibling &&
        parent !== container &&
        BLOCK_TAG_NAMES.has(parent.tagName) &&
        parent.childNodes.length === 1;
      if (!isTrailingSentinelBr) {
        pushPiece('\n', {});
      }
      return;
    }

    const nextStyle = isRoot ? style : readStyleFromElement(el, style);
    const isBlockChild = !isRoot && BLOCK_TAG_NAMES.has(tag);

    if (isBlockChild && el.previousSibling) {
      // Avoid doubling newline if previous sibling already emitted a newline at end
      const prevTxt = out.length > 0 ? out[out.length - 1].text : '';
      if (!prevTxt.endsWith('\n')) {
        pushPiece('\n', {});
      }
    }

    const children = Array.from(el.childNodes);
    for (const child of children) {
      walk(child, nextStyle, false);
    }

    // Check if container ends with a synthetic trailing BR we put for visual empty line:
    // Notice renderSegmentsIntoElement appends trailing BR whenever text ends with `\n`,
    // and reading `<br>` adds `\n` naturally. If user didn't add trailing newline and browser
    // appended a sentinel BR at root end, handle below.
  };

  walk(container, {}, true);

  // Strip one synthetic root-level trailing newline ONLY when container has solely a sentinel <br> and no text
  if (out.length === 1 && out[0].text === '\n' && container.childNodes.length === 1) {
    return [];
  }

  return mergeSegments(out);
}

/**
 * Computes UTF-16 character offsets [start, end] matching readElementToSegments() counting.
 */
export function getSelectionOffsetsInElement(
  container: HTMLElement
): { start: number; end: number } | null {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);

  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) {
    return null;
  }

  const measureOffset = (targetNode: Node, targetOffset: number): number => {
    let total = 0;
    let found = false;
    let lastCharWasNewline = false;

    const visit = (node: Node, isRoot: boolean) => {
      if (found) return;

      if (node === targetNode) {
        if (node.nodeType === Node.TEXT_NODE) {
          const sliceLen = Math.min(targetOffset, (node.nodeValue || '').length);
          total += sliceLen;
          if (sliceLen > 0) {
            lastCharWasNewline = (node.nodeValue || '')[sliceLen - 1] === '\n';
          }
          found = true;
          return;
        }
        // Element container offset: visit children up to targetOffset
        const kids = Array.from(node.childNodes);
        for (let i = 0; i < Math.min(targetOffset, kids.length); i++) {
          visit(kids[i], false);
          if (found) return;
        }
        found = true;
        return;
      }

      if (node.nodeType === Node.TEXT_NODE) {
        const val = node.nodeValue || '';
        if (val.length > 0) {
          total += val.length;
          lastCharWasNewline = val[val.length - 1] === '\n';
        }
        return;
      }

      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as HTMLElement;
      const tag = el.tagName;

      if (tag === 'BR') {
        const parent = el.parentElement;
        const isTrailingSentinelBr =
          parent &&
          !el.nextSibling &&
          parent !== container &&
          BLOCK_TAG_NAMES.has(parent.tagName) &&
          parent.childNodes.length === 1;
        if (!isTrailingSentinelBr) {
          total += 1;
          lastCharWasNewline = true;
        }
        return;
      }

      if (!isRoot && BLOCK_TAG_NAMES.has(tag) && el.previousSibling && !lastCharWasNewline) {
        total += 1;
        lastCharWasNewline = true;
      }

      for (const child of Array.from(el.childNodes)) {
        visit(child, false);
        if (found) return;
      }
    };

    visit(container, true);
    return total;
  };

  const a = measureOffset(range.startContainer, range.startOffset);
  const b = range.collapsed ? a : measureOffset(range.endContainer, range.endOffset);
  return { start: Math.min(a, b), end: Math.max(a, b) };
}

export function setSelectionOffsetsInElement(
  container: HTMLElement,
  startOffset: number,
  endOffset: number
): void {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  if (!sel) return;

  const doc = container.ownerDocument;
  const from = Math.max(0, Math.min(startOffset, endOffset));
  const to = Math.max(0, Math.max(startOffset, endOffset));

  const resolvePoint = (targetChar: number): { node: Node; offset: number } => {
    let cursor = 0;
    let lastPoint: { node: Node; offset: number } = { node: container, offset: 0 };

    const walk = (node: Node): { node: Node; offset: number } | null => {
      if (node.nodeType === Node.TEXT_NODE) {
        const len = (node.nodeValue || '').length;
        if (targetChar <= cursor + len) {
          return { node, offset: Math.max(0, targetChar - cursor) };
        }
        cursor += len;
        lastPoint = { node, offset: len };
        return null;
      }

      if (node.nodeType !== Node.ELEMENT_NODE) return null;
      const el = node as HTMLElement;
      if (el.tagName === 'BR') {
        if (targetChar <= cursor) {
          const parent = el.parentNode || container;
          const idx = Array.prototype.indexOf.call(parent.childNodes, el);
          return { node: parent, offset: Math.max(0, idx) };
        }
        cursor += 1;
        const parent = el.parentNode || container;
        const idx = Array.prototype.indexOf.call(parent.childNodes, el);
        lastPoint = { node: parent, offset: idx + 1 };
        return null;
      }

      for (const child of Array.from(el.childNodes)) {
        const hit = walk(child);
        if (hit) return hit;
      }
      return null;
    };

    return walk(container) || lastPoint;
  };

  const startPt = resolvePoint(from);
  const endPt = to === from ? startPt : resolvePoint(to);

  const range = doc.createRange();
  range.setStart(startPt.node, startPt.offset);
  range.setEnd(endPt.node, endPt.offset);
  sel.removeAllRanges();
  sel.addRange(range);
}
