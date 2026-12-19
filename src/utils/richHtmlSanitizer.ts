import DOMPurify from 'dompurify';

const RICH_HTML_TAG_RE =
  /<\/?(?:p|div|br|span|strong|b|em|i|u|s|strike|sub|sup|h[1-3]|ul|ol|li|blockquote|table|thead|tbody|tr|th|td|a|mark|figure|figcaption|img)(?:\s|>|\/|$)/i;

export const SAFE_INLINE_IMAGE_DATA_URL_RE =
  /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

// Allow full-resolution untouched raster data URLs when vault storage is unavailable
const MAX_INLINE_IMAGE_DATA_URL_LENGTH = 48_000_000;
const SAFE_RICH_IMAGE_ORIG_ID_RE = /^rtimg-[a-z0-9_-]{6,64}$/i;

export function isSafeInlineImageDataUrl(rawSrc?: string | null): boolean {
  if (!rawSrc || typeof rawSrc !== 'string') return false;
  const trimmed = rawSrc.trim();
  if (!trimmed || trimmed.length > MAX_INLINE_IMAGE_DATA_URL_LENGTH) return false;
  return SAFE_INLINE_IMAGE_DATA_URL_RE.test(trimmed);
}

const ALLOWED_TAGS = [
  'p',
  'div',
  'br',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'sub',
  'sup',
  'h1',
  'h2',
  'h3',
  'ul',
  'ol',
  'li',
  'blockquote',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'a',
  'mark',
  'figure',
  'figcaption',
  'img',
];

const ALLOWED_ATTRS = [
  'dir',
  'style',
  'href',
  'target',
  'rel',
  'src',
  'alt',
  'loading',
  'data-rt-b',
  'data-rt-c',
  'data-rt-h',
  'data-rt-img',
  'data-rt-align',
  'data-rt-width',
  'data-rt-orig-id',
  'data-rt-w',
  'data-rt-h',
  'colspan',
  'rowspan',
];

const SAFE_CSS_PROPERTIES = new Set([
  'color',
  'background-color',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-decoration',
  'text-align',
  'line-height',
  'margin-top',
  'margin-bottom',
  'margin-inline-start',
  'margin-right',
  'margin-left',
  'padding-inline-start',
  'width',
]);

const SAFE_CSS_VALUE_FORBIDDEN = /(?:url\s*\(|expression\s*\(|javascript:|vbscript:|data:|@import|;|\{|\})/i;

export function sanitizeInlineStyle(rawStyle: string): string {
  if (!rawStyle || typeof rawStyle !== 'string') return '';
  const cleanedParts: string[] = [];
  const declarations = rawStyle.split(';');
  for (const decl of declarations) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!SAFE_CSS_PROPERTIES.has(prop)) continue;
    if (!val || val.length > 90 || SAFE_CSS_VALUE_FORBIDDEN.test(val)) continue;
    if (prop === 'font-size' && !/^(?:\d{1,2}(?:\.\d+)?(?:px|pt|em|rem|%)|small|medium|large)$/i.test(val)) {
      continue;
    }
    if (prop === 'width') {
      const m = val.match(/^(\d{1,3})%$/);
      if (!m) continue;
      const num = Number(m[1]);
      if (!Number.isFinite(num) || num < 15 || num > 100) continue;
    }
    if (
      (prop === 'margin-top' ||
        prop === 'margin-bottom' ||
        prop === 'margin-inline-start' ||
        prop === 'margin-right' ||
        prop === 'margin-left' ||
        prop === 'padding-inline-start') &&
      !/^\d{1,3}(?:\.\d+)?(?:px|em|rem)$/i.test(val)
    ) {
      continue;
    }
    if (prop === 'line-height' && !/^(?:normal|\d(?:\.\d{1,2})?)$/i.test(val)) {
      continue;
    }
    if (prop === 'text-align' && !/^(?:right|left|center|justify|start|end)$/i.test(val)) {
      continue;
    }
    cleanedParts.push(`${prop}:${val}`);
  }
  return cleanedParts.join(';');
}

export function sanitizeSafeHttpHref(rawHref?: string | null): string | null {
  if (!rawHref || typeof rawHref !== 'string') return null;
  const trimmed = rawHref.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function isRichHtmlContent(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  return RICH_HTML_TAG_RE.test(raw);
}

let purifyHookInstalled = false;

function ensurePurifyConfigured(): void {
  if (purifyHookInstalled || typeof window === 'undefined') return;
  purifyHookInstalled = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node instanceof Element) {
      const styleAttr = node.getAttribute('style');
      if (styleAttr !== null) {
        const cleaned = sanitizeInlineStyle(styleAttr);
        if (cleaned) node.setAttribute('style', cleaned);
        else node.removeAttribute('style');
      }

      if (node.tagName === 'A') {
        const safeHref = sanitizeSafeHttpHref(node.getAttribute('href'));
        if (safeHref) {
          node.setAttribute('href', safeHref);
          node.setAttribute('target', '_blank');
          node.setAttribute('rel', 'noopener noreferrer nofollow');
        } else {
          node.removeAttribute('href');
          node.removeAttribute('target');
          node.removeAttribute('rel');
        }
      }

      if (node.tagName === 'IMG') {
        const srcAttr = node.getAttribute('src');
        if (isSafeInlineImageDataUrl(srcAttr)) {
          node.setAttribute('src', srcAttr!.trim());
          node.setAttribute('loading', 'lazy');
        } else {
          node.removeAttribute('src');
          node.parentNode?.removeChild(node);
          return;
        }
        const origIdAttr = node.getAttribute('data-rt-orig-id')?.trim();
        if (origIdAttr && SAFE_RICH_IMAGE_ORIG_ID_RE.test(origIdAttr)) {
          node.setAttribute('data-rt-orig-id', origIdAttr);
        } else {
          node.removeAttribute('data-rt-orig-id');
        }
        const wAttr = node.getAttribute('data-rt-w');
        if (wAttr) {
          const parsedNatW = parseInt(wAttr, 10);
          if (Number.isFinite(parsedNatW) && parsedNatW >= 1 && parsedNatW <= 30000) {
            node.setAttribute('data-rt-w', String(parsedNatW));
          } else {
            node.removeAttribute('data-rt-w');
          }
        }
        const hAttr = node.getAttribute('data-rt-h');
        if (hAttr) {
          const parsedNatH = parseInt(hAttr, 10);
          if (Number.isFinite(parsedNatH) && parsedNatH >= 1 && parsedNatH <= 30000) {
            node.setAttribute('data-rt-h', String(parsedNatH));
          } else {
            node.removeAttribute('data-rt-h');
          }
        }
      }

      if (node.tagName === 'FIGURE') {
        const imgFlag = node.getAttribute('data-rt-img');
        if (imgFlag && imgFlag !== '1') {
          node.removeAttribute('data-rt-img');
        }
        const alignAttr = node.getAttribute('data-rt-align');
        if (alignAttr && alignAttr !== 'right' && alignAttr !== 'center' && alignAttr !== 'left') {
          node.setAttribute('data-rt-align', 'center');
        }
        const widthAttr = node.getAttribute('data-rt-width');
        if (widthAttr) {
          const parsedW = parseInt(widthAttr, 10);
          if (Number.isFinite(parsedW) && parsedW >= 15 && parsedW <= 100) {
            node.setAttribute('data-rt-width', String(parsedW));
          } else {
            node.removeAttribute('data-rt-width');
          }
        }
      }

      const dirAttr = node.getAttribute('dir');
      if (dirAttr && dirAttr !== 'rtl' && dirAttr !== 'ltr' && dirAttr !== 'auto') {
        node.removeAttribute('dir');
      }
    }
  });
}

export function sanitizeRichHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  if (typeof window === 'undefined') {
    return rawHtml
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }
  ensurePurifyConfigured();
  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ALLOWED_ATTRS,
    ALLOW_DATA_ATTR: false,
    ADD_DATA_URI_TAGS: ['img'],
    KEEP_CONTENT: true,
  });
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Converts legacy `[b]...[/b]`, `[c=...]...[/c]`, `[h=...]...[/h]` tokens or plain text
 * into clean sanitized HTML ready for the Word-style editor or viewer.
 */
export function convertRichTextToSafeHtml(raw?: string | null): string {
  if (!raw) return '';
  if (isRichHtmlContent(raw)) {
    return sanitizeRichHtml(raw);
  }

  // Convert legacy `[b]/[c]/[h]` markup or plain newlines
  const TOKEN_RE = /\[(\/?)(b|c|h)(?:=([a-z]+))?\]/g;
  const VALID_C = new Set(['red', 'blue', 'green', 'amber', 'purple', 'teal']);
  const VALID_H = new Set(['yellow', 'green', 'cyan', 'pink', 'amber', 'purple']);

  let out = '';
  let boldDepth = 0;
  const colorStack: string[] = [];
  const highlightStack: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const emitText = (txt: string) => {
    if (!txt) return;
    const escapedLines = txt.split('\n').map(escapeHtmlText).join('<br>');
    const hasFmt = boldDepth > 0 || colorStack.length > 0 || highlightStack.length > 0;
    if (!hasFmt) {
      out += escapedLines;
      return;
    }
    const attrs: string[] = [];
    if (boldDepth > 0) attrs.push('data-rt-b="1"');
    if (colorStack.length > 0) attrs.push(`data-rt-c="${colorStack[colorStack.length - 1]}"`);
    if (highlightStack.length > 0) attrs.push(`data-rt-h="${highlightStack[highlightStack.length - 1]}"`);
    out += `<span ${attrs.join(' ')}>${escapedLines}</span>`;
  };

  TOKEN_RE.lastIndex = 0;
  while ((match = TOKEN_RE.exec(raw)) !== null) {
    const [full, slash, tagName, arg] = match;
    const isClose = slash === '/';
    let valid = false;
    if (!isClose) {
      if (tagName === 'b' && !arg) valid = true;
      else if (tagName === 'c' && arg && VALID_C.has(arg)) valid = true;
      else if (tagName === 'h' && arg && VALID_H.has(arg)) valid = true;
    } else if (!arg && (tagName === 'b' || tagName === 'c' || tagName === 'h')) {
      valid = true;
    }
    if (!valid) continue;

    if (match.index > lastIndex) {
      emitText(raw.slice(lastIndex, match.index));
    }
    lastIndex = match.index + full.length;

    if (!isClose) {
      if (tagName === 'b') boldDepth++;
      else if (tagName === 'c' && arg) colorStack.push(arg);
      else if (tagName === 'h' && arg) highlightStack.push(arg);
    } else {
      if (tagName === 'b' && boldDepth > 0) boldDepth--;
      else if (tagName === 'c' && colorStack.length > 0) colorStack.pop();
      else if (tagName === 'h' && highlightStack.length > 0) highlightStack.pop();
    }
  }

  if (lastIndex < raw.length) {
    emitText(raw.slice(lastIndex));
  }

  return sanitizeRichHtml(out);
}

/**
 * Extracts clean plain text from HTML without stripping non-tag math like "< 5 mg".
 */
export function extractPlainTextFromRichHtml(html: string): string {
  if (!html) return '';
  if (typeof window !== 'undefined' && typeof DOMParser !== 'undefined') {
    const clean = sanitizeRichHtml(html);
    const doc = new DOMParser().parseFromString(`<div>${clean}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return '';

    const parts: string[] = [];
    const blockTags = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'LI', 'BLOCKQUOTE', 'TR', 'FIGURE', 'FIGCAPTION']);

    const walk = (node: Node, isRoot: boolean) => {
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push(node.nodeValue || '');
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as HTMLElement;
      const tag = el.tagName;

      if (tag === 'BR') {
        parts.push('\n');
        return;
      }

      const isBlock = !isRoot && blockTags.has(tag);
      if (isBlock && parts.length > 0) {
        const last = parts[parts.length - 1];
        if (!last.endsWith('\n')) {
          parts.push('\n');
        }
      }

      if (tag === 'TD' || tag === 'TH') {
        if (el.previousElementSibling) {
          parts.push(' · ');
        }
      }

      for (const child of Array.from(el.childNodes)) {
        walk(child, false);
      }

      if (isBlock) {
        const last = parts[parts.length - 1] || '';
        if (!last.endsWith('\n')) {
          parts.push('\n');
        }
      }
    };

    walk(root, true);
    return parts
      .join('')
      .replace(/\u00a0/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trimEnd();
  }

  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h[1-3]|li|blockquote|tr)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .trimEnd();
}

const COMPACT_FORMAT_HINT_RE =
  /<(?:strong|b|em|i|u|s|strike|sub|sup|h[1-3]|ul|ol|li|blockquote|table|a|mark|span|figure|figcaption|img)\b|\sstyle=|\sdir=/i;

/**
 * Serializes a contentEditable container into compact storage string:
 * - If the content has zero rich formatting (plain text & line breaks only), returns pure plain text
 *   so plain fields stay lightweight and preserve 100% compatibility.
 * - Otherwise returns cleaned, sanitized compact HTML.
 */
export function serializeRichEditorElement(container: HTMLElement): string {
  const sanitized = sanitizeRichHtml(container.innerHTML);
  if (!sanitized.trim()) return '';

  // Remove empty sentinel breaks/divs if whole editor is empty
  const plain = extractPlainTextFromRichHtml(sanitized);
  const hasRichStructure = COMPACT_FORMAT_HINT_RE.test(sanitized);

  if (!hasRichStructure) {
    return plain;
  }

  // Strip empty wrapper spans
  return sanitized
    .replace(/<span>([^<]*)<\/span>/gi, '$1')
    .replace(/<(p|div)>\s*<br\s*\/?>\s*<\/\1>/gi, '<br>')
    .trim();
}
